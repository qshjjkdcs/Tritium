import test from 'node:test';
import assert from 'node:assert/strict';
import { wdlTarget, normalizedEntropy, expectedScore } from '../tools/auxiliary_targets.mjs';

test('auxiliary targets: WDL vector, entropy, expected score', () => {
  const t = wdlTarget(0);
  assert.equal(t.length, 3);
  assert.ok(Math.abs(t[0] + t[1] + t[2] - 1) < 1e-12);
  assert.ok(Math.abs(t[1] - 0.5) < 1e-9);
  assert.ok(Math.abs(normalizedEntropy([0.25, 0.25, 0.25, 0.25]) - 1) < 1e-12);
  assert.equal(normalizedEntropy([1, 0, 0]), 0);
  assert.ok(Math.abs(expectedScore([0.4, 0.2, 0.4]) - 0.5) < 1e-12);
});
