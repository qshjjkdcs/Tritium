import test from 'node:test';
import assert from 'node:assert/strict';
import { replayMix, forgetting, ewcPenalty } from '../tools/continual_learning.mjs';

test('continual learning: replay mix and forgetting', () => {
  assert.deepEqual(replayMix({ newSamples: 80, oldSamples: 100, oldFraction: 0.2 }), { newCount: 80, oldCount: 20 });
  assert.deepEqual(replayMix({ newSamples: 0, oldSamples: 0 }), { newCount: 0, oldCount: 0 });
  assert.deepEqual(replayMix({ newSamples: 10, oldSamples: 5, oldFraction: 0.5 }), { newCount: 10, oldCount: 5 });
  assert.ok(Math.abs(forgetting({ before: [-0.5, -0.6], after: [-0.4, -0.55] }) - 0.075) < 1e-12);
  assert.equal(forgetting({}), 0);
  assert.throws(() => forgetting({ before: [1], after: [] }));
});

test('continual learning: EWC penalty grows with drift', () => {
  assert.equal(ewcPenalty([1, 2], [1, 2], [1, 1], 3), 0);
  assert.equal(ewcPenalty([2, 2], [1, 2], [1, 0.5], 1), 1);
  assert.ok(ewcPenalty([2, 2], [1, 2], [1, 0.5], 2) > ewcPenalty([2, 2], [1, 2], [1, 0.5], 1));
});
