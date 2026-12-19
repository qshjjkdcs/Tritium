// Adaptive loss weighting (Training Acceleration Prompt Â§3, advanced item;
// feature flag `adaptiveLossWeighting`, off by default).
//
// Weights are nudged using validation losses (a task that lags the best task
// gets more weight) and stay bounded: [min, max], re-normalised to the
// previous total so the overall loss scale does not drift.

export function adaptLossWeights(weights, validationLoss, { min = 0.05, max = 2, rate = 0.1, margin = 0.05 } = {}) {
  const names = Object.keys(weights);
  if (!names.length) return {};
  const losses = names.map(n => Number(validationLoss[n]) || 0);
  const best = Math.min(...losses);
  const total = names.reduce((a, n) => a + weights[n], 0);
  const out = {};
  for (const n of names) {
    const w = weights[n];
    const loss = Number(validationLoss[n]) || 0;
    const rel = best > 0 ? (loss - best) / best : 0;
    const factor = rel > margin ? 1 + rate : 1 - rate * 0.5;
    out[n] = Math.max(min, Math.min(max, w * factor));
  }
  const sum = names.reduce((a, n) => a + out[n], 0);
  if (sum > 0) for (const n of names) out[n] = Math.max(min, Math.min(max, out[n] * total / sum));
  return out;
}
