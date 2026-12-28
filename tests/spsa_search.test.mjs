import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTuneRows, spsaPerturb, spsaUpdate } from '../tools/spsa_search.mjs';

test('tune export rows parse name, value and real bounds', () => {
  const rows = parseTuneRows([
    'LmrBase, int, 94, -6, 194, 10, 0.002',
    'NmpEvalDiv, int, 147, 20, 347, 16.35, 0.002',
    'ignored text',
    'LmrBase, float, 1, 0, 2, 1, 1',
  ].join('\n'));
  assert.deepEqual(rows.map(r => r.name), ['LmrBase', 'NmpEvalDiv']);
  assert.deepEqual(rows[1], { name: 'NmpEvalDiv', value: 147, min: 20, max: 347, cEnd: 16.35, rEnd: 0.002 });
  assert.deepEqual(parseTuneRows(''), []);
});

test('SPSA perturbations stay inside parameter bounds', () => {
  const params = [
    { name: 'a', value: 50, min: 0, max: 100 },
    { name: 'b', value: 10, min: 0, max: 20 },
  ];
  const plus = spsaPerturb(params, [1, -1], 0.1);
  assert.deepEqual(plus.map(p => p.value), [55, 9]);
  assert.deepEqual(params.map(p => p.value), [50, 10], 'input parameters are not mutated');
  assert.deepEqual(spsaPerturb(params, [1, 1], 10).map(p => p.value), [100, 20]);
  assert.deepEqual(spsaPerturb(params, [-1, -1], 10).map(p => p.value), [0, 0]);
});

test('SPSA update moves toward the better perturbed candidate', () => {
  const params = [
    { name: 'a', value: 50, min: 0, max: 100 },
    { name: 'b', value: 10, min: 0, max: 20 },
  ];
  const plus = spsaPerturb(params, [1, -1], 0.1);
  const minus = spsaPerturb(params, [1, -1], -0.1);
  const update = spsaUpdate(params, plus, minus, 0.6, 0.4, [1, -1], 0.1, 0.1);
  assert.ok(Math.abs(update.gradient[0] - 1) < 1e-12);
  assert.ok(Math.abs(update.gradient[1] + 1) < 1e-12);
  assert.deepEqual(update.params.map(p => p.value), [55, 9]);
  assert.throws(() => spsaUpdate(params, plus, minus, NaN, 0.4, [1, -1], 0.1, 0.05),
    /candidate scores/);
});
