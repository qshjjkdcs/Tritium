// Search-augmented reasoning v1 (LLM training technique #43): blend a policy
// prior with a search-derived score to re-rank candidate moves.

export function augmentWithSearch(candidates, { weight = 0.5 } = {}) {
  if (!(weight >= 0 && weight <= 1)) throw new Error('weight must be in [0,1]');
  return candidates
    .map(c => ({ ...c, score: (1 - weight) * (c.prior ?? 0) + weight * (c.search ?? 0) }))
    .sort((a, b) => b.score - a.score);
}
