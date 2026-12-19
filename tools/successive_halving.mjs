// Multi-fidelity optimisation primitive (Training Acceleration Prompt §3,
// advanced item; feature flag `multiFidelity`, off by default).
//
// Successive halving: screen many candidates with a small budget, keep the
// best 1/reductionFactor, multiply the budget, repeat — allocate larger
// budgets only to promising candidates.

export function successiveHalving(n, { budgetPerCandidate = 1, reductionFactor = 3, minKeep = 1 } = {}) {
  if (!Number.isSafeInteger(n) || n < 0 || !Number.isSafeInteger(minKeep) || minKeep < 1)
    throw new RangeError('Invalid candidate counts');
  if (!Number.isFinite(reductionFactor) || reductionFactor < 2)
    throw new RangeError('Expected reductionFactor >= 2');
  if (!Number.isFinite(budgetPerCandidate) || budgetPerCandidate <= 0)
    throw new RangeError('Expected a finite positive budget');
  const rounds = [];
  if (n < 1) return rounds;
  let candidates = n;
  let budget = budgetPerCandidate;
  while (candidates > minKeep) {
    rounds.push({ candidates, budget });
    candidates = Math.max(minKeep, Math.floor(candidates / reductionFactor));
    budget *= reductionFactor;
    if (!Number.isFinite(budget)) throw new RangeError('Round budget overflow');
  }
  rounds.push({ candidates, budget });
  return rounds;
}

// scored: array of {id, score} — keep the top keep by score (stable).
export function selectSurvivors(scored, keep) {
  return [...scored].sort((a, b) => b.score - a.score || String(a.id).localeCompare(String(b.id)))
    .slice(0, Math.max(0, keep));
}
