import test from 'node:test';
import assert from 'node:assert/strict';
import { successiveHalving, selectSurvivors } from '../tools/successive_halving.mjs';

test('successive halving schedule reduces candidates and multiplies budget', () => {
  assert.deepEqual(successiveHalving(9, { reductionFactor: 3, budgetPerCandidate: 1 }),
    [{ candidates: 9, budget: 1 }, { candidates: 3, budget: 3 }, { candidates: 1, budget: 9 }]);
  assert.deepEqual(successiveHalving(2, { reductionFactor: 2 }), [{ candidates: 2, budget: 1 }, { candidates: 1, budget: 2 }]);
  assert.deepEqual(successiveHalving(1), [{ candidates: 1, budget: 1 }]);
});

test('selectSurvivors keeps top scores, stable on ties', () => {
  const s = [{ id: 'b', score: 2 }, { id: 'a', score: 2 }, { id: 'c', score: 1 }];
  assert.deepEqual(selectSurvivors(s, 2).map(x => x.id), ['a', 'b']);
  assert.equal(selectSurvivors(s, 0).length, 0);
});

test('successive halving rejects stalled schedules and invalid budgets', () => {
  assert.deepEqual(successiveHalving(0), []);
  assert.throws(() => successiveHalving(Infinity), RangeError);
  for (const reductionFactor of [1, 0, NaN, Infinity])
    assert.throws(() => successiveHalving(3, { reductionFactor }), /reductionFactor/);
  assert.throws(() => successiveHalving(3, { minKeep: 0 }), RangeError);
  assert.throws(() => successiveHalving(3, { budgetPerCandidate: 0 }), RangeError);
  assert.throws(() => successiveHalving(3, { budgetPerCandidate: Number.MAX_VALUE }), /overflow/);
});
