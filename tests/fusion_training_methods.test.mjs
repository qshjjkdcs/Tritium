// Integration tests for Fusion's composed LLM-style training method inputs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSampleWeights, nextLearningRate, nextTaskLossWeights, trainingMethodSummary,
  TRAINING_METHOD_DEFAULTS,
} from '../tools/fusion_training_methods.mjs';

const rows = [
  { fen: '8/8/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', lastAbsError: 0.1 },
  { fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 1', lastAbsError: 0.3 },
  { fen: '8/8/4k3/8/8/4K3/4P3/8 w - - 0 1', lastAbsError: 0.2 },
  { fen: '8/8/4k3/8/8/4K3/4P3/8 b - - 0 1', lastAbsError: 0.9 },
];
test('sample weights combine curriculum phase focus, uniform floor and capped error priorities', () => {
  const r = computeSampleWeights(rows, { focus: { endgame: 1.5 }, floor: 0.2, alpha: 0.6, beta: 0.4, uniformFraction: 0.1 });
  assert.equal(r.weights.length, rows.length);
  assert.ok(r.weights.every(w => Number.isFinite(w) && w > 0));
  const mean = r.weights.reduce((a, b) => a + b, 0) / rows.length;
  assert.ok(Math.abs(mean - 1) < 1e-12, 'weights normalised to mean 1');
  assert.ok(r.phaseCounts.opening === 1 && r.phaseCounts.middlegame === 1 && r.phaseCounts.endgame === 2);
  assert.ok(r.phaseWeights.endgame.meanWeight > r.phaseWeights.opening.meanWeight, 'endgame curriculum boosted');
  assert.ok(r.hardRows >= 1, 'above-median previous errors counted as hard');
  assert.equal(r.rowsWithStoredError, 4);
  // Deterministic repeated calls.
  assert.deepEqual(computeSampleWeights(rows, { focus: { endgame: 1.5 }, floor: 0.2 }).weights, r.weights);
});
test('no stored errors falls back to uniform priorities without NaN', () => {
  const fresh = rows.map(({ lastAbsError, ...r }) => r);
  const r = computeSampleWeights(fresh, { focus: {}, floor: 0.2 });
  assert.ok(r.weights.every(Number.isFinite));
  assert.equal(r.rowsWithStoredError, 0);
  assert.equal(r.hardRows, 0);
  assert.ok(r.weights.every(w => Math.abs(w - 1) < 1e-12), 'uniform curriculum -> unit weights');
  assert.deepEqual(computeSampleWeights([], {}).weights, []);
});
test('warmup+cosine learning rate uses base early then decays to the configured floor', () => {
  const base = 0.001;
  const lr0 = nextLearningRate(0, { baseLr: base, warmupSteps: 1, totalSteps: 100, minLrFraction: 0.2 });
  const lr1 = nextLearningRate(1, { baseLr: base, warmupSteps: 1, totalSteps: 100, minLrFraction: 0.2 });
  const lr10 = nextLearningRate(10, { baseLr: base, warmupSteps: 1, totalSteps: 100, minLrFraction: 0.2 });
  const lr99 = nextLearningRate(100, { baseLr: base, warmupSteps: 1, totalSteps: 100, minLrFraction: 0.2 });
  assert.equal(lr0, base);
  assert.equal(lr1, base);
  assert.ok(lr10 < lr1 && lr10 > lr99);
  assert.ok(Math.abs(lr99 - 0.0002) < 1e-12);
  // Warmup branch on a multi-step warmup.
  assert.ok(nextLearningRate(0, { baseLr: base, warmupSteps: 4, totalSteps: 100 }) < base / 2);
});
test('adaptive task weights upweight the task with the lagging validation loss while preserving total', () => {
  const current = { eval: 1, wdl: 0.1 };
  const next = nextTaskLossWeights(current, { mse: 0.05, wdl: 0.7 }, { min: 0.025, max: 2, rate: 0.1, margin: 0.05 });
  assert.ok(next.wdl > current.wdl, 'larger WDL validation loss gets more weight');
  assert.ok(Math.abs(next.eval + next.wdl - (current.eval + current.wdl)) < 1e-9, 'total preserved');
  assert.ok(next.eval <= current.eval);
  const unchanged = nextTaskLossWeights(current, { mse: null, wdl: 0.7 });
  assert.deepEqual(unchanged, current);
  const disabled = nextTaskLossWeights({ eval: 1, wdl: 0 }, { mse: 0.05, wdl: 0.7 });
  assert.deepEqual(disabled, { eval: 1, wdl: 0 });
  for (let i = 0; i < 100; i++) {
    const c = nextTaskLossWeights(current, { mse: 0.05, wdl: 0.7 }, { min: 0.025, max: 2, rate: 0.1, margin: 0.05 });
    assert.ok(c.wdl <= 2 && c.eval >= 0.025 && Number.isFinite(c.eval + c.wdl));
  }
});
test('method summary advertises the integrated techniques and defaults', () => {
  const s = trainingMethodSummary({ amp: 'bf16', focus: { endgame: 1.5 } });
  assert.equal(s.curriculumLearning.enabled, true);
  assert.equal(s.prioritizedReplayHardExamples.enabled, true);
  assert.equal(s.auxiliaryWdlObjective.enabled, true);
  assert.equal(s.adaptiveLossWeighting.enabled, true);
  assert.equal(s.adaptiveLearningRate.enabled, true);
  assert.equal(s.precomputedSparseIndices.enabled, true);
  assert.equal(s.mixedPrecision, 'bf16');
  assert.deepEqual(TRAINING_METHOD_DEFAULTS.curriculumFocus, { endgame: 1.5 });
});
