import test from 'node:test';
import assert from 'node:assert/strict';
import { selectWeaknessTargets, positionKeyOf } from '../tools/targeted_selfplay.mjs';

test('positionKeyOf drops move counters', () => {
  assert.equal(positionKeyOf('8/8/8/8/8/8/8/K6k w - - 0 1'), positionKeyOf('8/8/8/8/8/8/8/K6k w - - 9 77'));
});

test('selectWeaknessTargets clusters canonical positions, ranks by count then loss, filters', () => {
  const w = [
    { fen: '8/8/8/8/8/8/8/K6k w - - 0 1', seeLossCp: 500 },
    { fen: '8/8/8/8/8/8/8/K6k w - - 7 40', seeLossCp: 300 },
    { fen: '8/8/8/8/8/8/8/K6k b - - 0 1', seeLossCp: 900 },
  ];
  const r = selectWeaknessTargets(w, { minLoss: 100 });
  assert.equal(r.length, 2);
  assert.equal(r[0].count, 2);
  assert.equal(r[0].maxLoss, 500);
  assert.equal(r[0].avgLoss, 400);
  assert.equal(selectWeaknessTargets(w, { minLoss: 600 }).length, 1);
  assert.equal(selectWeaknessTargets(w, { limit: 1 }).length, 1);
});
