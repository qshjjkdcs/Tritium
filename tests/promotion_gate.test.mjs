import test from 'node:test';
import assert from 'node:assert/strict';
import { candidatePoints, candidatePairScores, acceptance } from '../tools/promotion_gate.mjs';

test('promotion gate: candidate points and pair scores', () => {
  assert.equal(candidatePoints({ aIsWhite: true, result: '1-0' }), 0);
  assert.equal(candidatePoints({ aIsWhite: false, result: '1-0' }), 1);
  assert.equal(candidatePoints({ aIsWhite: true, result: '1/2-1/2' }), 0.5);
  const pairs = candidatePairScores([
    { aIsWhite: true, result: '1-0' }, { aIsWhite: false, result: '1-0' },
    { aIsWhite: true, result: '1-0' }, { aIsWhite: false, result: '1/2-1/2' }
  ]);
  assert.deepEqual(pairs, [1, 0.5]);
  assert.throws(() => candidatePairScores([{ aIsWhite: true, result: '1-0' }]));
  assert.throws(() => candidatePairScores([{ aIsWhite: true, result: '1-0' }, { aIsWhite: true, result: '1-0' }]));
});

test('promotion gate: accept only positive CI lower bound', () => {
  const win = acceptance([1.5, 1.5, 2, 1.5, 2]);
  assert.equal(win.accepted, true);
  assert.ok(win.elo95[0] > 0);
  const unclear = acceptance([1, 1, 1, 2, 1]);
  assert.equal(unclear.accepted, false);
  const even = acceptance([1, 1, 1, 1, 1]);
  assert.equal(even.accepted, false);
});
