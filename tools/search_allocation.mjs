// Adaptive search allocation v1 (Training Acceleration Prompt §2.1).
//
// Positions are ranked by cheap-search signals: uncertainty, tactical
// complexity, surprise and teacher disagreement. The highest-score candidates
// get a deeper node budget; a random deep-search CONTROL sample (regardless of
// score) is always included so selection bias can be estimated.
//
// This module only plans budgets — it does not run searches. It records the
// assigned depth and whether an item is a control so labels keep their budget
// and confidence provenance.

export function allocationScore(c) {
  const g = (k) => (Number.isFinite(c[k]) ? Math.max(0, Math.min(1, c[k])) : 0);
  return 0.4 * g('uncertainty') + 0.2 * g('tactics') + 0.2 * g('surprise') + 0.2 * g('disagreement');
}

export class AdaptiveSearchAllocator {
  constructor({ shallowDepth = 8, deepDepth = 12, controlFraction = 0.1, rng = Math.random } = {}) {
    this.shallowDepth = shallowDepth;
    this.deepDepth = deepDepth;
    this.controlFraction = controlFraction;
    this.rng = rng;
  }

  // candidates: [{key, uncertainty, tactics, surprise, disagreement}]
  // deepBudget: how many positions may receive the deep budget.
  allocate(candidates, deepBudget) {
    const n = candidates.length;
    // Never let a missing or non-finite budget disable the selection limit.
    const deep = Number.isFinite(deepBudget) ? Math.max(0, Math.min(n, Math.floor(deepBudget))) : 0;
    if (!(Number.isSafeInteger(this.shallowDepth) && this.shallowDepth > 0 &&
          Number.isSafeInteger(this.deepDepth) && this.deepDepth > this.shallowDepth))
      throw new RangeError('expected increasing positive integer depths');
    if (!Number.isFinite(this.controlFraction) || this.controlFraction < 0 || this.controlFraction > 1)
      throw new RangeError('expected controlFraction in [0, 1]');
    if (!deep) {
      return {
        assignments: candidates.map(c => ({
          key: c.key, depth: this.shallowDepth, control: false, score: allocationScore(c),
        })),
        stats: { n, deepBudget: 0, control: 0, deepened: 0, meanPriorityScore: 0 },
      };
    }
    const controlCount = Math.min(deep, Math.max(1, Math.round(deep * this.controlFraction)));
    const scored = candidates.map((c, i) => ({ i, score: allocationScore(c) }));
    const byScore = [...scored].sort((a, b) => b.score - a.score || a.i - b.i);

    // Pick the control sample uniformly from all candidates (no score peeking).
    const pool = scored.map(s => s.i);
    for (let k = pool.length - 1; k > 0; k--) {
      const u = this.rng();
      if (!Number.isFinite(u) || u < 0 || u >= 1) throw new RangeError('expected RNG output in [0, 1)');
      const j = Math.floor(u * (k + 1));
      [pool[k], pool[j]] = [pool[j], pool[k]];
    }
    const control = new Set(pool.slice(0, controlCount));
    const chosen = new Set(control);
    for (const s of byScore) {
      if (chosen.size >= deep) break;
      chosen.add(s.i);
    }

    const assignments = candidates.map((c, i) => ({
      key: c.key, depth: chosen.has(i) ? this.deepDepth : this.shallowDepth,
      control: control.has(i), score: scored[i].score,
    }));
    const deepScores = scored.filter(s => chosen.has(s.i) && !control.has(s.i)).map(s => s.score);
    return {
      assignments,
      stats: {
        n, deepBudget: deep, control: control.size,
        deepened: chosen.size, meanPriorityScore: deepScores.length
          ? deepScores.reduce((a, b) => a + b, 0) / deepScores.length : 0,
      },
    };
  }
}
