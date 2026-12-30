import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeClockUse } from '../tools/xenon_campaign_time_audit.mjs';

const game = (aIsWhite, plies, remainingW, remainingB) => ({
  aIsWhite, plies, moves: Array.from({ length: plies }, (_, i) => 'm' + i),
  result: '1/2-1/2', reason: 'repetition', remainingMs: { w: remainingW, b: remainingB },
});

test('clock audit reconstructs per-arm charged time and pair differences', () => {
  const evenOpening = 'startpos moves e2e4 e7e5';
  const record = {
    schema: 'tritium-search-sprt-v1',
    config: { seed: 1, clock: { baseMs: 500, incMs: 5 } },
    pairs: [{
      index: 0, opening: evenOpening,
      games: [game(true, 4, 500, 480), game(false, 4, 485, 495)],
    }],
  };
  const r = analyzeClockUse([record]);
  assert.equal(r.totals.pairs, 1);
  assert.equal(r.totals.games, 2);
  assert.deepEqual(r.totals.movesA, 4);
  assert.deepEqual(r.totals.movesB, 4);
  assert.equal(r.totals.usedMsA, 25);
  assert.equal(r.totals.usedMsB, 55);
  assert.equal(r.pairTimeDifferenceMs.mean, 30);
  assert.equal(r.pairTimeDifferenceMs.pairsBUsedMore, 1);
  assert.deepEqual(r.counts, [0, 0, 1, 0, 0]);
  assert.ok(Math.abs(r.score - 0.5) < 1e-12);
  assert.ok(Math.abs(r.elo) < 1e-12);
  assert.equal(r.byGameResult.draw.games, 2);
  assert.equal(r.byGameResult.draw.meanUsedA, 12.5);
  assert.equal(r.byGameResult.draw.meanUsedB, 27.5);
  assert.equal(r.byPairScore['2'].pairs, 1);
  assert.equal(r.byPairScore['2'].meanDiffMs, 15);
  assert.deepEqual(r.timeDiffQuartiles, []);
});

test('clock audit handles an odd opening prefix (Black starts the timed game)', () => {
  const record = {
    schema: 'tritium-search-sprt-v1',
    config: { seed: 2, clock: { baseMs: 500, incMs: 5 } },
    pairs: [{
      index: 0, opening: 'startpos moves e2e4',
      games: [game(true, 3, 490, 500), game(false, 3, 505, 490)],
    }],
  };
  const r = analyzeClockUse([record]);
  // Game 1: A is White (1 timed move), B is Black (2 timed moves).
  // Game 2: A is Black (2 timed moves), B is White (1 timed move).
  assert.equal(r.totals.movesA, 3);
  assert.equal(r.totals.movesB, 3);
  assert.equal(r.totals.usedMsA, 35);
  assert.equal(r.totals.usedMsB, 10);
  assert.equal(r.pairTimeDifferenceMs.mean, -25);
});
