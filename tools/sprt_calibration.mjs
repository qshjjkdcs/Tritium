#!/usr/bin/env node
// Deterministic Monte Carlo calibration of the pentanomial SPRT.
// Pair outcomes follow independent games with a fixed draw rate; this is a
// model for checking error rates, not a claim about real-engine outcomes.
import { expectedScore, sprtPentanomialFromCounts } from './bench_stats.mjs';
import { pathToFileURL } from 'node:url';

export function gamePairProbabilities(win, draw, loss) {
  const p = [win, draw, loss];
  if (p.some(x => !Number.isFinite(x) || x < -1e-12)
      || Math.abs(win + draw + loss - 1) > 1e-12)
    throw new RangeError('win/draw/loss probabilities must be non-negative and sum to 1');
  return [loss * loss, 2 * loss * draw, draw * draw + 2 * win * loss, 2 * win * draw, win * win];
}

export function pairProbabilitiesForElo(elo, drawRate = 0.5) {
  if (!Number.isFinite(elo) || !(drawRate >= 0 && drawRate <= 1))
    throw new RangeError('invalid elo or drawRate');
  const score = expectedScore(elo);
  const win = score - drawRate / 2;
  const loss = 1 - win - drawRate;
  return gamePairProbabilities(win, drawRate, loss);
}

function makeRng(seed) {
  let x = (seed >>> 0) || 0x9e3779b9;
  return () => {
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

// Draw bucket 0..4 = pair score 0, .5, 1, 1.5, 2.
function sampleBucket(rng, probabilities) {
  const u = rng();
  let acc = 0;
  for (let i = 0; i < 5; i++) {
    acc += probabilities[i];
    if (u < acc) return i;
  }
  return 4;
}

export function simulateSprtCalibration({
  pairProbabilities, trials = 1000, maxPairs = 512, minPairs = 4, seed = 0x51a7c0de,
  elo0 = 0, elo1 = 5, alpha = 0.05, beta = 0.05, pseudocount = 0.1,
}) {
  if (!Array.isArray(pairProbabilities) || pairProbabilities.length !== 5
      || pairProbabilities.some(x => !Number.isFinite(x) || x < 0)
      || Math.abs(pairProbabilities.reduce((a, b) => a + b, 0) - 1) > 1e-9)
    throw new RangeError('pairProbabilities must be five non-negative probabilities summing to 1');
  if (!Number.isSafeInteger(trials) || trials < 1 || !Number.isSafeInteger(maxPairs) || maxPairs < 1
      || !Number.isSafeInteger(minPairs) || minPairs < 0 || minPairs > maxPairs)
    throw new RangeError('invalid simulation sample settings');
  const options = { elo0, elo1, alpha, beta, pseudocount };
  const rng = makeRng(seed);
  const outcomes = { 'accept-h0': 0, 'accept-h1': 0, continue: 0 };
  for (let t = 0; t < trials; t++) {
    const counts = [0, 0, 0, 0, 0];
    let pairs = 0;
    let decision = 'continue';
    while (pairs < maxPairs) {
      counts[sampleBucket(rng, pairProbabilities)]++;
      pairs++;
      if (pairs >= minPairs)
        decision = sprtPentanomialFromCounts(counts, options).decision;
      if (decision !== 'continue')
        break;
    }
    outcomes[decision]++;
  }
  return { trials, maxPairs, minPairs, ...outcomes,
    rates: { 'accept-h0': outcomes['accept-h0'] / trials,
      'accept-h1': outcomes['accept-h1'] / trials, continue: outcomes.continue / trials } };
}

function parseArgs(argv) {
  const a = { elo: 0, draw: 0.5, trials: 5000, maxPairs: 128, minPairs: 4,
    elo0: 0, elo1: 5, alpha: 0.05, beta: 0.05, pseudocount: 0.1, seed: 0x51a7c0de, json: false };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--json') { a.json = true; continue; }
    if (!key.startsWith('--') || i + 1 >= argv.length) throw new Error('expected --option value: ' + key);
    const value = argv[++i];
    const name = key.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    if (!(name in a)) throw new Error('unknown option ' + key);
    a[name] = typeof a[name] === 'boolean' ? value === 'true' : Number(value);
  }
  return a;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = parseArgs(process.argv.slice(2));
  const probs = pairProbabilitiesForElo(a.elo, a.draw);
  const result = simulateSprtCalibration({ pairProbabilities: probs, ...a });
  if (a.json) console.log(JSON.stringify({ elo: a.elo, draw: a.draw, ...result }, null, 2));
  else console.log(`sprt_calibration: elo=${a.elo} maxPairs=${a.maxPairs} trials=${a.trials} `
    + `accept-h0=${result.rates['accept-h0'].toFixed(4)} accept-h1=${result.rates['accept-h1'].toFixed(4)} `
    + `continue=${result.rates.continue.toFixed(4)}`);
}
