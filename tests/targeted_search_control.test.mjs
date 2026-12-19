import test from 'node:test';
import assert from 'node:assert/strict';
import { planTargetedSearch, totalBudget } from '../tools/targeted_search_control.mjs';

test('targeted search control: boosts only target moves', () => {
  const p = planTargetedSearch(['e2e4', 'd2d4', { uci: 'g1f3' }], ['d2d4'], { baseMs: 100, boost: 2 });
  assert.deepEqual(p.map(x => x.ms), [100, 200, 100]);
  assert.equal(p[1].uci, 'd2d4');
  assert.equal(totalBudget(p), 400);
  assert.equal(planTargetedSearch([], []).length, 0);
  assert.throws(() => planTargetedSearch(['a'], [], { baseMs: 0 }));
  assert.throws(() => planTargetedSearch(['a'], [], { boost: 0.5 }));
});
