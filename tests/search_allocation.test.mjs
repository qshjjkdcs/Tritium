import test from 'node:test';
import assert from 'node:assert/strict';
import { AdaptiveSearchAllocator, allocationScore } from '../tools/search_allocation.mjs';

function lcg(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

test('adaptive search allocation: high-signal positions deepened, control sample kept', () => {
  const cands = Array.from({ length: 100 }, (_, i) => ({
    key: 'k' + i, uncertainty: i < 10 ? 1 : 0, tactics: 0, surprise: 0, disagreement: 0,
  }));
  const a = new AdaptiveSearchAllocator({ shallowDepth: 8, deepDepth: 16, controlFraction: 0.1, rng: lcg(7) });
  const r = a.allocate(cands, 20);
  assert.equal(r.assignments.length, 100);
  assert.equal(r.stats.deepened, 20);
  assert.equal(r.stats.control, 2);
  assert.equal(r.assignments.filter(x => x.depth === 16).length, 20);
  for (let i = 0; i < 10; i++) assert.equal(r.assignments[i].depth, 16); // top signals selected
  assert.equal(r.assignments.filter(x => x.control).length, 2);
  assert.ok(r.assignments.filter(x => x.depth === 16).every(x => x.score >= 0));
  assert.ok(allocationScore({ uncertainty: 1 }) === 0.4);
});

test('adaptive search allocation: deterministic with seed; control varies with rng', () => {
  const cands = Array.from({ length: 50 }, (_, i) => ({ key: 'k' + i, uncertainty: 0, tactics: i < 5 ? 1 : 0 }));
  const a1 = new AdaptiveSearchAllocator({ rng: lcg(1) });
  const a2 = new AdaptiveSearchAllocator({ rng: lcg(1) });
  assert.deepEqual(a1.allocate(cands, 10).assignments, a2.allocate(cands, 10).assignments);
  const c1 = a1.allocate(cands, 10).assignments.filter(x => x.control).map(x => x.key).join(',');
  const c3 = new AdaptiveSearchAllocator({ rng: lcg(99) }).allocate(cands, 10).assignments.filter(x => x.control).map(x => x.key).join(',');
  assert.notEqual(c1, c3);
});
