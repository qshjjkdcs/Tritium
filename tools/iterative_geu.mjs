// Iterative generate-evaluate-update training v1 (LLM technique #45): a generic
// round loop over injected generate / evaluate / update callbacks.

export function iterateGenerateEvaluateUpdate({ generate, evaluate, update, rounds = 2, keep = 1 }, seed) {
  if (!(rounds >= 1)) throw new Error('rounds must be >= 1');
  if (!(keep >= 1)) throw new Error('keep must be >= 1');
  let state = seed, best = null, bestScore = -Infinity;
  const history = [];
  for (let r = 0; r < rounds; r++) {
    const candidates = generate(state, r) || [];
    if (!candidates.length) break;
    const scored = candidates.map(c => ({ c, s: evaluate(c, r) })).sort((a, b) => b.s - a.s).slice(0, keep);
    if (scored[0].s > bestScore) { bestScore = scored[0].s; best = scored[0].c; }
    history.push(scored[0].s);
    state = update(state, scored.map(x => x.c), r);
  }
  return { best, bestScore, history, state };
}
