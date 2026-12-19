import test from 'node:test';
import assert from 'node:assert/strict';
import { adaptLossWeights } from '../tools/adaptive_loss_weights.mjs';

test('adaptive loss weights: lagging task gains weight, total is preserved, bounds respected', () => {
  const out = adaptLossWeights({ a: 1, b: 1 }, { a: 1, b: 2 });
  assert.ok(out.b > out.a);
  assert.ok(Math.abs(out.a + out.b - 2) < 1e-12);
  const bounded = adaptLossWeights({ a: 0.06, b: 5 }, { a: 10, b: 0 }, { min: 0.05, max: 2 });
  assert.ok(bounded.a >= 0.05 && bounded.a <= 2);
  assert.ok(bounded.b <= 2);
  assert.deepEqual(adaptLossWeights({}, {}), {});
});
