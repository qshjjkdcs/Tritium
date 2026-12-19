// Adversarial self-play v1 (advanced technique, behind the adversarialSelfPlay
// flag; default off): multiplicative opponent weights that up-weight opponents
// which currently trouble Tritium, so the next self-play games target weaknesses.

export function opponentScore({ wins = 0, losses = 0, draws = 0 } = {}) {
  const games = wins + losses + draws;
  return games ? (wins + 0.5 * draws) / games : 0.5;
}

// weights: { [opponentId]: weight } (unnormalised ok). results: { [id]: {wins,losses,draws} }.
// Returns normalised weights; opponents that score poorly for us get more weight.
export function updateOpponentWeights(weights = {}, results = {}, { eta = 1 } = {}) {
  const out = { ...weights };
  for (const [id, r] of Object.entries(results)) {
    const s = opponentScore(r);
    out[id] = (out[id] ?? 1) * Math.exp(eta * (0.5 - s));
  }
  let total = 0;
  for (const v of Object.values(out)) total += v;
  if (!(total > 0)) return out;
  for (const k of Object.keys(out)) out[k] = out[k] / total;
  return out;
}

export function sampleOpponent(weights, rng = Math.random) {
  const entries = Object.entries(weights).filter(([, w]) => w > 0);
  if (!entries.length) throw new Error('no positive opponent weight');
  const total = entries.reduce((a, [, w]) => a + w, 0);
  let x = rng() * total;
  for (const [id, w] of entries) { x -= w; if (x <= 0) return id; }
  return entries[entries.length - 1][0];
}
