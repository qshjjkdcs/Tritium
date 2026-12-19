import test from 'node:test';
import assert from 'node:assert/strict';
import { architectureSignature, canWarmStart, lrAt } from '../tools/warm_start.mjs';

test('architecture signature is canonical and detects incompatibility', () => {
  const a = { layers: [{ in: 768, out: 32 }, { in: 32, out: 1 }], features: 'v1' };
  const b = { features: 'v1', layers: [{ out: 32, in: 768 }, { out: 1, in: 32 }] };
  assert.equal(architectureSignature(a), architectureSignature(b));
  assert.equal(canWarmStart(a, b), true);
  assert.equal(canWarmStart(a, { ...a, features: 'v2' }), false);
  assert.equal(canWarmStart(a, { ...a, layers: [{ in: 768, out: 64 }, { in: 64, out: 1 }] }), false);
});

test('lr schedule: warmup then cosine decay to min fraction', () => {
  const o = { baseLr: 1e-3, warmupSteps: 10, totalSteps: 100 };
  assert.ok(lrAt(0, o) < lrAt(5, o));
  assert.equal(lrAt(9, o), 1e-3);
  assert.equal(lrAt(10, o), 1e-3);
  assert.ok(lrAt(50, o) < 1e-3 && lrAt(50, o) > 1e-4);
  assert.ok(Math.abs(lrAt(100, o) - 1e-4) < 1e-12);
  assert.ok(lrAt(60, o) <= lrAt(50, o));
});
