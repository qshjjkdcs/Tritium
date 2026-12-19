import test from 'node:test';
import assert from 'node:assert/strict';
import { iterateGenerateEvaluateUpdate } from '../tools/iterative_geu.mjs';

test('iterative generate-evaluate-update: keeps best and history', () => {
  const r = iterateGenerateEvaluateUpdate({
    generate: st => [{ v: st }, { v: st + 1 }], evaluate: c => c.v, update: st => st + 1, rounds: 3, keep: 1
  }, 0);
  assert.equal(r.best.v, 3);
  assert.equal(r.bestScore, 3);
  assert.deepEqual(r.history, [1, 2, 3]);
  assert.throws(() => iterateGenerateEvaluateUpdate({ generate: () => [], evaluate: x => x, update: s => s, rounds: 0 }, 0));
  const empty = iterateGenerateEvaluateUpdate({ generate: () => [], evaluate: x => x, update: s => s, rounds: 2 }, 0);
  assert.equal(empty.best, null);
  assert.deepEqual(empty.history, []);
});
