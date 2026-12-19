// Adaptive opponent curriculum v1 (advanced technique, behind the metaLearning
// flag, default off): pick the opponent band whose current win rate is closest
// to a challenge-point target, and step difficulty accordingly.
// (tools/meta_learning.mjs holds the separate UCB1 bandit.)

export function challengeBand(bands, target = 0.75) {
  if (!bands.length) throw new Error('no opponent bands');
  let best = null, bestD = Infinity;
  for (const b of bands) {
    const d = Math.abs(b.rate - target);
    if (d < bestD) { bestD = d; best = b; }
  }
  return best.id;
}

export function adaptationStep(rate, { target = 0.75, step = 0.1, tolerance = 0.05 } = {}) {
  if (rate > target + tolerance) return step;   // too easy -> raise difficulty
  if (rate < target - tolerance) return -step; // too hard  -> lower difficulty
  return 0;
}
