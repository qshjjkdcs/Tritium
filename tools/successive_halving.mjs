// Multi-fidelity optimisation primitive (Training Acceleration Prompt §3,
// advanced item; feature flag `multiFidelity`, off by default).
//
// Successive halving: screen many candidates with a small budget, keep the
// best 1/reductionFactor, multiply the budget, repeat — allocate larger
// budgets only to promising candidates.

export function successiveHalving(n, { budgetPerCandidate = 1, reductionFactor = 3, minKeep = 1 } = {}) {
  const rounds = [];
  if (n < 1) return rounds;
  let candidates = n;
  let budget = budgetPerCandidate;
  while (candidates > minKeep) {
    rounds.push({ candidates, budget });
    candidates = Math.max(minKeep, Math.floor(candidates / reductionFactor));
    budget *= reductionFactor;
  }
  rounds.push({ candidates, budget });
  return rounds;
}

// scored: array of {id, score} — keep the top keep by score (stable).
export function selectSurvivors(scored, keep) {
  return [...scored].sort((a, b) => b.score - a.score || String(a.id).localeCompare(String(b.id)))
    .slice(0, Math.max(0, keep));
}
