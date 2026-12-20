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

test('invalid and exhausted budgets stay shallow without consuming control randomness', () => {
  const a = new AdaptiveSearchAllocator({ rng: () => assert.fail('no budget') });
  const rows = Array.from({length:50}, (_, key) => ({key, uncertainty:.5}));
  for (const budget of [undefined, null, '3', NaN, Infinity, -Infinity, -1, 0, .99]) {
    const {stats, assignments} = a.allocate(rows, budget);
    assert.deepEqual(stats, { n:50, deepBudget:0, deepened:0, control:0, meanPriorityScore:0 });
    assert.ok(assignments.every(x => x.depth===8 && !x.control && x.score===.2));
  }
  assert.deepEqual(a.allocate([], 5).assignments, []);
});

test('controls count toward the deep budget even at the boundaries', () => {
  const rows = Array.from({length:17}, (_, key) => ({key, uncertainty:key/17}));
  for (const controlFraction of [0, .1, .5, 1]) {
    const a = new AdaptiveSearchAllocator({controlFraction, rng:lcg(7)});
    for (const budget of [1, 2.5, 9, 17, 200]) {
      const {stats, assignments} = a.allocate(rows, budget);
      assert.equal(stats.deepened, Math.min(rows.length, Math.floor(budget)));
      assert.equal(assignments.filter(x => x.depth===12).length, stats.deepened);
      assert.equal(assignments.filter(x => x.control).length, stats.control);
      assert.ok(stats.control>=1 && stats.control<=stats.deepened);
      assert.ok(assignments.every(x => !x.control || x.depth===12));
    }
  }
  for (const options of [{controlFraction:NaN}, {controlFraction:1.1}, {shallowDepth:0},
    {deepDepth:8}, {deepDepth:Infinity}, {rng:()=>1}, {rng:()=>NaN}])
    assert.throws(() => new AdaptiveSearchAllocator(options).allocate(rows, 2), RangeError);
});
