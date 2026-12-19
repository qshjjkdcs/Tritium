import test from 'node:test';
import assert from 'node:assert/strict';
import { PrioritizedReplay } from '../tools/replay_priorities.mjs';

function lcg(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

test('prioritized replay: high priority sampled more, priorities capped', () => {
  const r = new PrioritizedReplay({ alpha: 0.6, beta: 0.4, uniformFraction: 0, maxPriority: 100, rng: lcg(1) });
  for (let i = 0; i < 10; i++) r.add('i' + i, 1);
  r.update(5, 5000);
  assert.equal(r.entries[5].priority, 100); // capped
  let hit = 0;
  for (let k = 0; k < 1000; k++) if (r.sample(1).indices[0] === 5) hit++;
  assert.ok(hit > 500, 'high priority item should dominate: ' + hit);
});

test('prioritized replay: uniform fraction keeps exploration, weights bounded', () => {
  const r = new PrioritizedReplay({ alpha: 0.6, beta: 0.4, uniformFraction: 1, rng: lcg(2) });
  for (let i = 0; i < 10; i++) r.add(i, i === 0 ? 100 : 1);
  const q = r.probabilities();
  q.forEach(x => assert.ok(Math.abs(x - 0.1) < 1e-12));
  const s = r.sample(50);
  assert.ok(s.weights.every(w => w > 0 && w <= 1 + 1e-12));
  assert.ok(Math.max(...s.weights) === 1);
  // with uniformFraction=0 the low-priority item has a larger IS weight than the high one
  const r2 = new PrioritizedReplay({ alpha: 0.6, beta: 0.4, uniformFraction: 0, rng: lcg(3) });
  for (let i = 0; i < 10; i++) r2.add(i, i === 0 ? 100 : 1);
  const s2 = r2.sample(200);
  const lowW = s2.weights.filter((_, k) => s2.indices[k] !== 0);
  const highW = s2.weights.filter((_, k) => s2.indices[k] === 0);
  if (lowW.length && highW.length) assert.ok(Math.max(...lowW) > Math.min(...highW));
});
