import test from 'node:test';
import assert from 'node:assert/strict';
import { challengeBand, adaptationStep } from '../tools/opponent_curriculum.mjs';

test('opponent curriculum: challenge point and adaptation step', () => {
  const bands = [{ id: 'easy', rate: 0.9 }, { id: 'mid', rate: 0.78 }, { id: 'hard', rate: 0.4 }];
  assert.equal(challengeBand(bands, 0.75), 'mid');
  assert.equal(challengeBand(bands, 0.5), 'hard');
  assert.equal(adaptationStep(0.9), 0.1);
  assert.equal(adaptationStep(0.5), -0.1);
  assert.equal(adaptationStep(0.75), 0);
  assert.throws(() => challengeBand([]));
});
