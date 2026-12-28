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

export function expectedScore(elo) {
  return 1 / (1 + Math.pow(10, -elo / 400));
}

// Logistic SPRT (fractional score: wins=1, draws=0.5, losses=0).
// Bounds: L = ln(beta/(1-alpha)), U = ln((1-beta)/alpha).
export function sprt({ wins, losses, draws }, { elo0 = -1.5, elo1 = 1.5, alpha = 0.05, beta = 0.05 } = {}) {
  const n = wins + losses + draws;
  const score = wins + draws / 2;
  const p0 = expectedScore(elo0);
  const p1 = expectedScore(elo1);
  const llr = score * Math.log(p1 / p0) + (n - score) * Math.log((1 - p1) / (1 - p0));
  const lower = Math.log(beta / (1 - alpha));
  const upper = Math.log((1 - beta) / alpha);
  return { llr, lower, upper,
           decision: llr >= upper ? 'accept-h1' : llr <= lower ? 'accept-h0' : 'continue' };
}

// A colour-reversed game pair scores 0, 1/2, 1, 3/2 or 2 for the tested
// engine. Keeping the five pair outcomes (rather than two independent games)
// preserves the opening/colour correlation.
export function pentanomial(pairScores) {
  if (!Array.isArray(pairScores)) throw new TypeError('pairScores must be an array');
  const counts = [0, 0, 0, 0, 0];
  for (const points of pairScores) {
    if (typeof points !== 'number' || !Number.isFinite(points))
      throw new RangeError('pair score must be a finite number');
    const bucket = points * 2;
    if (!Number.isInteger(bucket) || bucket < 0 || bucket > 4)
      throw new RangeError('pair score must be 0, 0.5, 1, 1.5 or 2');
    counts[bucket]++;
  }
  const pairs = pairScores.length;
  const score = pairs ? pairScores.reduce((sum, x) => sum + x, 0) / (2 * pairs) : null;
  return { counts, pairs, games: 2 * pairs, score, elo: score === null ? null : eloFromScore(score) };
}

// Generalized paired SPRT using the pentanomial mean and variance
// (Van den Bergh / Fishtest-style approximation). A small per-bucket prior
// keeps the variance positive and the LLR finite for tiny or one-sided samples.
// This is a sequential screening test; it is not a standalone release gate.
export function sprtPentanomialFromCounts(counts,
  { elo0 = 0, elo1 = 5, alpha = 0.05, beta = 0.05, pseudocount = 0.1 } = {}) {
  if (!Array.isArray(counts) || counts.length !== 5
      || counts.some(count => !Number.isSafeInteger(count) || count < 0))
    throw new RangeError('expected five non-negative safe-integer pair counts');
  if (!(Number.isFinite(elo0) && Number.isFinite(elo1) && elo0 < elo1))
    throw new RangeError('expected finite elo0 < elo1');
  for (const p of [alpha, beta]) if (!(p > 0 && p < 0.5)) throw new RangeError('alpha/beta must be in (0, 0.5)');
  if (!(Number.isFinite(pseudocount) && pseudocount >= 0)) throw new RangeError('invalid pseudocount');

  const pairs = counts.reduce((sum, count) => sum + count, 0);
  const totalPoints = counts.reduce((sum, count, i) => sum + count * i / 2, 0);
  const score = pairs ? totalPoints / (2 * pairs) : null;
  const summary = { counts: [...counts], pairs, games: 2 * pairs, score,
    elo: score === null ? null : eloFromScore(score) };
  const weighted = summary.counts.map(count => count + pseudocount);
  const total = weighted.reduce((sum, count) => sum + count, 0);
  const mean = weighted.reduce((sum, count, i) => sum + count * i / 4, 0) / total;
  const variance = weighted.reduce((sum, count, i) => sum + count * (i / 4 - mean) ** 2, 0) / total;
  const s0 = expectedScore(elo0);
  const s1 = expectedScore(elo1);
  const llr = summary.pairs * (s1 - s0) * (2 * mean - s0 - s1) / (2 * variance);
  const lower = Math.log(beta / (1 - alpha));
  const upper = Math.log((1 - beta) / alpha);
  return {
    ...summary, llr, lower, upper, regularizedMean: mean, variance,
    elo0, elo1, alpha, beta,
    decision: llr >= upper ? 'accept-h1' : llr <= lower ? 'accept-h0' : 'continue',
  };
}

export function sprtPentanomial(pairScores,
  options = {}) {
  return sprtPentanomialFromCounts(pentanomial(pairScores).counts, options);
}
