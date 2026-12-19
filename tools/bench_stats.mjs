// M17 — statistics for engine matches: Elo difference from score and SPRT.

export function eloFromScore(score) {
  if (score <= 0) return -Infinity;
  if (score >= 1) return Infinity;
  return -400 * Math.log10(1 / score - 1);
}

export function eloDiff({ wins, losses, draws }) {
  const n = wins + losses + draws;
  if (!n) return null;
  return eloFromScore((wins + draws / 2) / n);
}

// Logistic SPRT (fractional score: wins=1, draws=0.5, losses=0).
// Bounds: L = ln(beta/(1-alpha)), U = ln((1-beta)/alpha).
export function sprt({ wins, losses, draws }, { elo0 = -1.5, elo1 = 1.5, alpha = 0.05, beta = 0.05 } = {}) {
  const n = wins + losses + draws;
  const score = wins + draws / 2;
  const p0 = 1 / (1 + Math.pow(10, -elo0 / 400));
  const p1 = 1 / (1 + Math.pow(10, -elo1 / 400));
  const llr = score * Math.log(p1 / p0) + (n - score) * Math.log((1 - p1) / (1 - p0));
  const lower = Math.log(beta / (1 - alpha));
  const upper = Math.log((1 - beta) / alpha);
  return { llr, lower, upper,
           decision: llr >= upper ? 'accept-h1' : llr <= lower ? 'accept-h0' : 'continue' };
}
