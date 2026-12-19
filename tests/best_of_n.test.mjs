import test from 'node:test';
import assert from 'node:assert/strict';
import { bestOfN, topK } from '../tools/best_of_n.mjs';

test('best-of-N picks highest-scoring candidate', () => {
  const c = [{ m: 'a', score: 1 }, { m: 'b', score: 5 }, { m: 'c', score: 3 }];
  assert.equal(bestOfN(c).best.m, 'b');
  assert.equal(bestOfN(c).score, 5);
  assert.equal(bestOfN([]), null);
  assert.deepEqual(topK(c, 2).map(x => x.m), ['b', 'c']);
  assert.deepEqual(topK(c, 0), []);
  assert.throws(() => topK(c, -1));
  assert.equal(bestOfN(['x', 'y'], s => (s === 'y' ? 1 : 0)).best, 'y');
});
