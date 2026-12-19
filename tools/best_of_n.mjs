// Best-of-N candidate generation v1 (LLM training technique #42): pick the
// highest-scoring candidate from N sampled/generated options (verifier-guided).

export function bestOfN(candidates, score = c => (c && typeof c.score === 'number' ? c.score : -Infinity)) {
  if (!candidates.length) return null;
  let best = candidates[0], bestScore = score(best);
  for (let i = 1; i < candidates.length; i++) {
    const s = score(candidates[i]);
    if (s > bestScore) { bestScore = s; best = candidates[i]; }
  }
  return { best, score: bestScore };
}

export function topK(candidates, k, score = c => (c && typeof c.score === 'number' ? c.score : -Infinity)) {
  if (!(k >= 0)) throw new Error('k must be >= 0');
  return candidates.map(c => ({ c, s: score(c) })).sort((a, b) => b.s - a.s).slice(0, k).map(x => x.c);
}
