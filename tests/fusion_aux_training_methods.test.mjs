// Deuterium/Xenon structured-student method integration tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { trainGbdt, predictGbdtProbabilities } from '../tools/deuterium_gbdt.mjs';
import { trainGbdtModel } from '../tools/xenon_pipeline.mjs';

function dRows() {
  const rows = [];
  for (let i = 0; i < 18; i++) {
    const label = i % 3;
    rows.push({ features: [label + (i % 5) * 0.01, (i % 7) * 0.2, i % 2], label, weight: 1 });
  }
  return rows;
}
const dBase = { rows: dRows(), numClasses: 3, rounds: 5, maxDepth: 2, learningRate: 0.2, minSamplesLeaf: 1, l2: 0.1, seed: 7 };

test('Deuterium label smoothing and focal-style hard-example weighting are valid, deterministic options', () => {
  const off = trainGbdt(dBase);
  const same = trainGbdt(dBase);
  assert.deepEqual(same, off, 'default path deterministic');
  assert.equal(off.boosting.labelSmoothing, 0);
  assert.equal(off.boosting.hardExampleGamma, 0);
  const ls = trainGbdt({ ...dBase, labelSmoothing: 0.1 });
  assert.equal(ls.boosting.labelSmoothing, 0.1);
  assert.notDeepEqual(ls.trees, off.trees, 'label smoothing changes the fitted trees');
  const hard = trainGbdt({ ...dBase, hardExampleGamma: 1 });
  assert.notDeepEqual(hard.trees, off.trees, 'hard-example gamma changes the weighted boosting path');
  for (const model of [off, ls, hard]) {
    for (const r of dBase.rows) {
      const p = predictGbdtProbabilities(model, r.features);
      assert.equal(p.length, 3);
      assert.ok(p.every(Number.isFinite), 'finite probabilities');
      assert.ok(Math.abs(p.reduce((a, b) => a + b, 0) - 1) < 1e-9);
    }
  }
  assert.throws(() => trainGbdt({ ...dBase, labelSmoothing: -0.1 }), /labelSmoothing/);
  assert.throws(() => trainGbdt({ ...dBase, hardExampleGamma: -1 }), /hardExampleGamma/);
});

function xData() {
  const X = [], y = [];
  for (let i = 0; i < 14; i++) {
    X.push([i % 2, (i % 5) / 5, (i % 3) / 3, i / 14, ((i * 3) % 7) / 7, i % 4,
      ((i * 5) % 11) / 11, (i % 3) / 3, (i % 2), ((i * 2) % 5) / 5]);
    y.push(Math.round((Math.sin(i * 1.7) * 0.6 + (i % 3 === 0 ? 0.4 : -0.1)) * 1000) / 1000);
  }
  return { X, y };
}
const xBase = { ...xData(), clip: { min: -1.25, max: 1.25 }, trees: 6, maxDepth: 2, learningRate: 0.1, minSamplesLeaf: 1, l2: 0, decisionThreshold: 0 };

test('Xenon sample weighting and residual hard-example mining preserve the default path and validate inputs', () => {
  const off = trainGbdtModel(xBase);
  const ones = trainGbdtModel({ ...xBase, sampleWeights: new Array(xBase.X.length).fill(1) });
  assert.deepEqual(ones, off, 'unit sample weights are exactly the unweighted path');
  const weighted = trainGbdtModel({ ...xBase, sampleWeights: xBase.X.map((_, i) => i % 3 === 0 ? 2.5 : 1) });
  assert.notDeepEqual(weighted.trees, off.trees, 'burst weights change tree values');
  const hard = trainGbdtModel({ ...xBase, hardExampleGamma: 1 });
  assert.notDeepEqual(hard.trees, off.trees, 'residual hard-example reweighting changes the booster');
  assert.ok(hard.trees.length > 0 && hard.trees.length <= 6);
  assert.throws(() => trainGbdtModel({ ...xBase, sampleWeights: [-1, ...new Array(xBase.X.length - 1).fill(1)] }), /nonnegative/);
  assert.throws(() => trainGbdtModel({ ...xBase, hardExampleGamma: -1 }), /hardExampleGamma/);
});
