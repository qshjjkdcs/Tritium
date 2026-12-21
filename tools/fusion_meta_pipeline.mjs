// Fusion meta-learning pipeline ("learning to learn").
// Repo definition: train across diverse opponents / styles / strengths / search budgets,
// adapt quickly to previously unseen opponents, use held-out opponent splits, prefer
// lightweight adaptation with a robust general-play fallback (see
// docs/TRAINING_ACCELERATION_PROMPT.md and TRAINING_METHODS_REGISTER.md #26).
// Builds on tools/opponent_curriculum.mjs (challengeBand + adaptationStep) and
// tools/meta_learning.mjs (UCB1 experiment bandit).
// This is NOT hyper-parameter tuning; that is tools/fusion_hparam_search.mjs.
import { challengeBand, adaptationStep } from './opponent_curriculum.mjs';

export const META_SCHEMA = 'fusion-meta-pipeline-v1';
const clamp01 = v => Math.max(0, Math.min(1, Number(v)));

export function makeBands(opponents) {
  return opponents.map(o => ({ id: o.id, style: o.style || 'unknown', strength: o.strength ?? 50,
    budget: o.budget ?? null, rate: o.rate ?? 0.5 }));
}

// Deterministic disjoint opponent split (no held-out opponent may appear in training tasks).
export function splitOpponents(opponents, holdoutRate = 0.25) {
  const n = Math.max(1, Math.round(opponents.length * holdoutRate));
  const sorted = [...opponents].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const holdout = sorted.filter((_, i) => i % Math.max(2, Math.round(1 / holdoutRate)) === 1).slice(0, n);
  const held = new Set(holdout.map(o => o.id));
  const train = sorted.filter(o => !held.has(o.id));
  return { train, holdout };
}

// One inner adaptation episode on the training opponent distribution.
// play({id,style,strength,budget,game}) -> number in [0,1] or {score} = actual game score.
export async function runMetaEpisode({ bands: inputBands, play, maxGames = 160, target = 0.75,
  tolerance = 0.05, adaptStep = 0.1, alpha = 0.25, patience = 24 }) {
  if (typeof play !== 'function') throw new Error('play callback required (actual opponent games)');
  const bands = makeBands(inputBands);
  const trace = [];
  let gamesToThreshold = null, inBandGames = 0;
  for (let g = 1; g <= maxGames; g++) {
    const id = challengeBand(bands, target);
    const band = bands.find(b => b.id === id);
    const raw = await play({ id: band.id, style: band.style, strength: band.strength, budget: band.budget, game: g });
    const score = clamp01(typeof raw === 'object' && raw !== null ? raw.score : raw);
    band.rate = band.rate * (1 - alpha) + score * alpha;
    const delta = adaptationStep(band.rate, { target, step: adaptStep, tolerance });
    if (delta) {
      band.strength = Math.max(0, Math.min(100, band.strength + delta * 10));
      band.rate = band.rate * 0.85 + 0.5 * 0.15; // drifting band slightly resets the estimate
    }
    trace.push({ game: g, band: band.id, score, rate: Math.round(band.rate * 1000) / 1000, delta });
    if (bands.every(b => Math.abs(b.rate - target) <= tolerance)) {
      if (gamesToThreshold === null) gamesToThreshold = g;
      if (++inBandGames >= patience) break;
    } else inBandGames = 0;
  }
  return { schema: META_SCHEMA, kind: 'meta-episode', target, tolerance, games: trace.length, gamesToThreshold,
    adaptationSpeed: gamesToThreshold ? Math.round((1 / gamesToThreshold) * 10000) / 10000 : 0,
    bands: bands.map(b => ({ ...b, rate: Math.round(b.rate * 1000) / 1000 })), trace };
}

// Meta-test: adaptation measured on opponents never used in the meta-train episode.
export async function metaTest({ holdoutBands, play, gamesPerOpponent = 4, target = 0.75 }) {
  if (typeof play !== 'function') throw new Error('play callback required (actual opponent games)');
  const bands = makeBands(holdoutBands);
  const results = [];
  for (const b of bands) {
    let sum = 0, n = 0;
    for (let g = 1; g <= gamesPerOpponent; g++) {
      const raw = await play({ id: b.id, style: b.style, strength: b.strength, budget: b.budget, game: g });
      sum += clamp01(typeof raw === 'object' && raw !== null ? raw.score : raw); n++;
    }
    const rate = n ? sum / n : 0;
    results.push({ id: b.id, style: b.style, strength: b.strength, budget: b.budget, games: n, score: rate,
      adapted: 0.5 + (rate - target) * 0.5 });
  }
  const mean = results.length ? results.reduce((s, r) => s + r.score, 0) / results.length : null;
  return { schema: META_SCHEMA, kind: 'meta-test', target, holdoutGames: gamesPerOpponent, meanHoldoutScore: mean, results };
}

// Run the outer loop: meta-train episodes on train opponents + meta-test on held-out bands.
export async function runMetaPipeline({ opponents, playTrain, playHoldout, episodes = 1, holdoutRate = 0.25,
  maxGames = 160, gamesPerOpponent = 4, target = 0.75 }) {
  const { train, holdout } = splitOpponents(opponents, holdoutRate);
  if (!train.length || !holdout.length) throw new Error('meta split needs at least one train and one held-out opponent');
  const eps = [];
  for (let e = 0; e < episodes; e++) eps.push(await runMetaEpisode({ bands: train, play: playTrain, maxGames, target }));
  const test = await metaTest({ holdoutBands: holdout, play: playHoldout, gamesPerOpponent, target });
  return { schema: META_SCHEMA, kind: 'meta-pipeline-run', createdAt: new Date().toISOString(),
    trainOpponents: train.map(o => o.id), holdoutOpponents: holdout.map(o => o.id),
    episodes: eps, metaTest: test, fastAdaptation: eps.map(e => e.gamesToThreshold) };
}
