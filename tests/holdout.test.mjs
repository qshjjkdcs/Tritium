import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

function run(input, valid = true) {
  const cmd = process.platform === 'win32' ? './holdout.exe' : './holdout';
  const r = spawnSync(cmd, [], { input, encoding: 'utf8', timeout: 10000 });
  assert.ifError(r.error);
  assert.equal(r.status, valid ? 0 : 1, r.stderr);
  if (!valid) {
    assert.equal(r.stdout, '');
    assert(!r.stderr.includes('private-id'));
    return;
  }
  return JSON.parse(r.stdout);
}
function near(a, b) { assert(Math.abs(a-b) < 1e-9, [a,b].join(' vs ')); }

test('cold start counts every move and never learns held-out replies', () => {
  const r = run('test a w e2e4\ntest b w e2e4 e7e5 g1f3');
  assert.equal(r.coverage, 0);
  assert.equal(r.positions, 3);
  assert.deepEqual(r.adaptive, r.uniform);
  near(r.uniform.logLoss, (2*Math.log(20)+Math.log(29))/3);
});

test('Laplace probabilities, calibration bins, Brier and top-1', () => {
  const r = run('train a w e2e4\ntest b w e2e4 c7c5');
  const p = 1.5/11;
  near(r.adaptive.logLoss, -Math.log(p));
  near(r.adaptive.brier, (1-p)**2 + 19*(0.5/11)**2);
  near(r.uniform.brier, 0.95);
  near(r.adaptive.ece, 1-p);
  assert.equal(r.adaptive.bins[1][0], 1);
  assert.equal(r.adaptive.top1, 1);
});

test('unseen contexts and changed choices stay in the denominator', () => {
  const r = run('train a b e2e4 e7e5\ntest b b e2e4 c7c5\ntest c b d2d4 d7d5');
  assert.equal(r.coverage, 0.5);
  assert.equal(r.adaptive.top1, 0);
  assert(r.adaptive.logLoss > r.uniform.logLoss);
  for (const t of [r.scanUs, r.indexedUs]) {
    assert(t.mean >= 0 && t.median >= 0 && t.p95 >= t.median);
  }
});

test('invalid games, reused ids, reversed splits and missing tests fail closed', () => {
  for (const rows of [
    'train a b e2e4', 'test private-id w e2e5', 'train a w e2e4',
    'train a w e2e4\ntest a w d2d4', 'test a w e2e4\ntrain b w d2d4',
    'test a x d2d4', 'test a w e2e4 e7e3',
  ]) run(rows, false);
});
