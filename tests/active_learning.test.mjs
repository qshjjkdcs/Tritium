import test from 'node:test';
import assert from 'node:assert/strict';
import { acquisitionScore, selectForLabeling } from '../tools/active_learning.mjs';
import { flagEnabled } from '../tools/feature_flags.mjs';

test('acquisition score mix and top-k selection with exploration', () => {
  assert.ok(Math.abs(acquisitionScore({ uncertainty: 1, disagreement: 1, novelty: 1, expectedValue: 1 }) - 1) < 1e-12);
  assert.ok(Math.abs(acquisitionScore({ uncertainty: 1 }) - 0.4) < 1e-12);

  const cands = Array.from({ length: 100 }, (_, i) => ({ uncertainty: i < 10 ? 1 : 0 }));
  let s = 7; const rng = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  const r = selectForLabeling(cands, 10, { exploreFraction: 0.1, rng });
  assert.equal(r.selected.length, 10);
  assert.equal(r.explore.length, 1);
  for (let i = 0; i < 9; i++) assert.ok(r.selected.includes(i));
  assert.equal(flagEnabled('activeLearning', {}), false); // behind flag, off by default
});
