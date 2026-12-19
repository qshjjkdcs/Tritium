import test from 'node:test';
import assert from 'node:assert/strict';
import { exactScore } from '../tools/search_targets.mjs';

test('distillation requires exact first-PV cp at the requested depth', () => {
  const root = 'info depth 5 seldepth 6 multipv 1 score cp -24 nodes 123 pv e7e5';
  assert.deepEqual(exactScore(root, 5), { searchCp: -24, searchDepth: 5, searchNodes: 123 });
  assert.equal(exactScore(root, 6), null);
  for (const bad of ['mate 2', 'cp 0 lowerbound', 'cp -3 upperbound'])
    assert.equal(exactScore(root.replace('cp -24', bad), 5), null);
  assert.equal(exactScore(root.replace('multipv 1', 'multipv 2'), 5), null);
});
