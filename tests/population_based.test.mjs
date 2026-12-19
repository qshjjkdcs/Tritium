import test from 'node:test';
import assert from 'node:assert/strict';
import { PopulationBasedTraining } from '../tools/population_based.mjs';

test('PBT: worst members copy a top performer and are perturbed; best is untouched', () => {
  let s = 5; const rng = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  const pbt = new PopulationBasedTraining([{ lr: 0.1 }, { lr: 0.2 }, { lr: 0.3 }, { lr: 0.4 }],
    { fraction: 0.5, perturb: 0.1, rng });
  const next = pbt.step([10, 1, 5, 0]);
  assert.equal(next[0].lr, 0.1);           // best hyperparameters unchanged
  assert.notEqual(next[3].lr, 0.4);        // worst replaced by copy+perturb
  assert.ok(next[3].lr > 0 && Number.isFinite(next[3].lr));
  assert.equal(pbt.pop.length, 4);
});
