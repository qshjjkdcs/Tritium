import test from 'node:test';
import assert from 'node:assert/strict';
import { symmetricScale, fakeQuantize, quantizationError } from '../tools/quantization_aware.mjs';

test('quantisation-aware training: symmetric fake quantisation', () => {
  assert.deepEqual(fakeQuantize([127, -127, 0, 64], 8), [127, -127, 0, 64]);
  assert.equal(symmetricScale([0, 0]), 1);
  assert.equal(quantizationError([127, -127, 0, 64], 8), 0);
  const e = quantizationError([0.1, 0.23, -0.47], 8);
  assert.ok(e >= 0 && e < 1e-4, 'error ' + e);
  assert.equal(fakeQuantize([10], 2)[0], 10);
  assert.throws(() => symmetricScale([1], 1));
});
