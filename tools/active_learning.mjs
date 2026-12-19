// Active learning acquisition scoring (Training Acceleration Prompt §3,
// advanced item; feature flag `activeLearning`, off by default).
//
// Scores unlabeled candidates by a weighted mix of uncertainty, teacher
// disagreement, novelty and expected learning value per unit cost, and selects
// the top-k for labelling. Exploration is preserved by also returning a random
// fallback slice.

export const ACQUISITION_WEIGHTS = Object.freeze({
  uncertainty: 0.4, disagreement: 0.3, novelty: 0.2, expectedValue: 0.1,
});

export function acquisitionScore(c, weights = ACQUISITION_WEIGHTS) {
  let s = 0;
  for (const [k, w] of Object.entries(weights)) {
    const v = Number(c[k]);
    s += w * (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
  }
  return s;
}

export function selectForLabeling(candidates, k, { weights = ACQUISITION_WEIGHTS, exploreFraction = 0.1, rng = Math.random } = {}) {
  const n = candidates.length;
  const take = Math.max(0, Math.min(n, Math.floor(k)));
  const explore = Math.min(take, Math.max(1, Math.round(take * exploreFraction)));
  const ranked = candidates.map((c, i) => ({ i, score: acquisitionScore(c, weights) }))
    .sort((a, b) => b.score - a.score || a.i - b.i);
  const chosen = new Set(ranked.slice(0, take - explore).map(x => x.i));
  const pool = ranked.map(x => x.i).filter(i => !chosen.has(i));
  for (let j = pool.length - 1; j > 0; j--) { const r = Math.floor(rng() * (j + 1)); [pool[j], pool[r]] = [pool[r], pool[j]]; }
  const exploreSet = new Set(pool.slice(0, explore));
  for (const i of exploreSet) chosen.add(i);
  return { selected: [...chosen], top: ranked.slice(0, take).map(x => x.i),
           explore: [...exploreSet], scores: ranked };
}
