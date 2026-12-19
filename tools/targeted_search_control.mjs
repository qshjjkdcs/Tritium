// Targeted search control v1 (advanced technique, behind the
// targetedSearchControl flag, default off): give extra search budget to the
// moves that correspond to known weaknesses/targets.

export function planTargetedSearch(moves, targets = [], { baseMs = 100, boost = 1.5 } = {}) {
  if (!(baseMs > 0) || !(boost >= 1)) throw new Error('invalid budget or boost');
  const t = new Set(targets);
  return moves.map(m => {
    const uci = typeof m === 'string' ? m : m.uci;
    return { uci, ms: baseMs * (t.has(uci) ? boost : 1) };
  });
}

export function totalBudget(plan) {
  return plan.reduce((s, p) => s + p.ms, 0);
}
