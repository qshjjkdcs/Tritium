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
    const deep = Math.max(0, Math.min(n, Math.floor(deepBudget)));
    const controlCount = Math.min(deep, Math.max(1, Math.round(deep * this.controlFraction)));
    const scored = candidates.map((c, i) => ({ i, score: allocationScore(c) }));
    const byScore = [...scored].sort((a, b) => b.score - a.score || a.i - b.i);

    // Pick the control sample uniformly from all candidates (no score peeking).
    const pool = scored.map(s => s.i);
    for (let k = pool.length - 1; k > 0; k--) {
      const j = Math.floor(this.rng() * (k + 1));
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
      control: control.has(i), score: allocationScore(c),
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
