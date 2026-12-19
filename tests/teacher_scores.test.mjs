import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreToWhiteCp, wdlFromWhiteCp, compareTeachers, MATE_BASE } from '../tools/teacher_scores.mjs';

test('teacher scores: perspective, mate and WDL normalisation', () => {
  assert.equal(scoreToWhiteCp({ cp: 100, sideToMove: 'w' }), 100);
  assert.equal(scoreToWhiteCp({ cp: 100, sideToMove: 'b' }), -100);
  assert.equal(scoreToWhiteCp({ mate: 3, sideToMove: 'w' }), MATE_BASE - 3);
  assert.equal(scoreToWhiteCp({ mate: -2, sideToMove: 'b' }), MATE_BASE - 2); // black to move is mated -> white winning
  const zero = wdlFromWhiteCp(0);
  assert.ok(Math.abs(zero.draw - 0.5) < 1e-9);
  assert.ok(Math.abs(zero.win + zero.draw + zero.loss - 1) < 1e-9);
  const plus = wdlFromWhiteCp(400);
  assert.ok(plus.win > zero.win && plus.loss < zero.loss);
  assert.equal(wdlFromWhiteCp(MATE_BASE - 5).win, 1);
});

test('teacher agreement: tolerance-based comparison', () => {
  const r = compareTeachers([0, 100, 200], [10, 400, 210], { toleranceCp: 50 });
  assert.equal(r.n, 3);
  assert.equal(r.agree, 2);
  assert.equal(r.disagree, 1);
  assert.equal(r.disagreed.length, 1);
  assert.ok(Math.abs(r.meanAbsDiff - (10 + 300 + 10) / 3) < 1e-9);
});

test('teacher comparison cannot silently drop unmatched or invalid scores', () => {
  assert.throws(() => compareTeachers([1, 2], [1]), /equal lengths/);
  assert.throws(() => compareTeachers([NaN], [0]), /finite/);
  assert.throws(() => compareTeachers([0], [0], { toleranceCp: -1 }), /tolerance/);
  assert.throws(() => compareTeachers([Number.MAX_VALUE], [-Number.MAX_VALUE]), /overflow/);
});
