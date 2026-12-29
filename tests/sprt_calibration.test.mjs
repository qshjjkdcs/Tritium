import test from 'node:test';
import assert from 'node:assert/strict';
import { expectedScore, pentanomial, sprtPentanomial, sprtPentanomialFromCounts } from '../tools/bench_stats.mjs';
import { gamePairProbabilities, pairProbabilitiesForElo, simulateSprtCalibration } from '../tools/sprt_calibration.mjs';

test('counts SPRT is mathematically identical to pair-score SPRT', () => {
  const optionSets = [
    {},
    { elo0: 0, elo1: 5, alpha: 0.05, beta: 0.05, pseudocount: 0.1 },
    { elo0: -1.5, elo1: 1.5, alpha: 0.1, beta: 0.2, pseudocount: 0 },
  ];
  for (const pairScores of [[], [0], [1], [0, 1, 2, 1.5, 0.5, 1, 1], [2, 2, 0.5, 1.5]])
    for (const options of optionSets) {
      const summary = pentanomial(pairScores);
      assert.deepEqual(sprtPentanomial(pairScores, options),
        sprtPentanomialFromCounts(summary.counts, options));
    }
  assert.throws(() => sprtPentanomialFromCounts([1, 2, 3]), /five/);
  assert.throws(() => sprtPentanomialFromCounts([1, -1, 0, 0, 0]), /five/);
});

test('game-pair probabilities preserve the expected score', () => {
  for (const [elo, draw] of [[0, 0.5], [5, 0.5], [20, 0.6], [-10, 0.2]]) {
    const p = pairProbabilitiesForElo(elo, draw);
    assert.ok(Math.abs(p.reduce((a, b) => a + b, 0) - 1) < 1e-12);
    const meanPairPoints = p.reduce((sum, prob, i) => sum + prob * i / 2, 0);
    assert.ok(Math.abs(meanPairPoints - 2 * expectedScore(elo)) < 1e-12);
  }
  assert.throws(() => pairProbabilitiesForElo(0, 1.1), /drawRate/);
  assert.throws(() => gamePairProbabilities(0.4, 0.4, 0.1), /sum to 1/);
});

test('calibration simulation is deterministic and rates sum to one', () => {
  const input = { pairProbabilities: pairProbabilitiesForElo(0, 0.5),
    trials: 300, maxPairs: 128, minPairs: 4, seed: 12345 };
  const a = simulateSprtCalibration(input);
  const b = simulateSprtCalibration(input);
  assert.deepEqual(a, b);
  const total = a.rates['accept-h0'] + a.rates['accept-h1'] + a.rates.continue;
  assert.ok(Math.abs(total - 1) < 1e-12);
  assert.ok(a.rates['accept-h0'] <= 0.02);
  assert.ok(a.rates['accept-h1'] <= 0.02);
});
