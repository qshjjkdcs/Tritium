import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

function run(input, valid = true, args = [], temperature = '1.0') {
  const cmd = process.platform === 'win32' ? './holdout.exe' : './holdout';
  const r = spawnSync(cmd, args, { input, encoding: 'utf8', timeout: 10000, env: { ...process.env, TRITIUM_HOLDOUT_TEMP: temperature } });
  // For expected-failure input the engine may exit before consuming all stdin (EPIPE).
  if (!valid && r.error && r.error.code === 'EPIPE') { /* expected */ } else assert.ifError(r.error);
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

const stream = input => run(input, true, ['--online']);

test('forecast precedes update and frozen mode is unchanged', () => {
  const rows = 'test first w e2e4\ntest second w e2e4';
  const frozen = run(rows);
  const r = stream(rows);
  assert(!('online' in frozen));
  assert.deepEqual(r.adaptive, frozen.adaptive);
  assert.equal(r.covered, 0);
  assert.equal(r.online.covered, 1);
  const p = 1.5 / 11;
  near(r.online.expanding.logLoss, -(Math.log(0.05) + Math.log(p))/2);
  near(r.online.mixture.logLoss, -(Math.log(0.05) + Math.log((0.05 + 2*p)/3))/2);
});

test('history and recent evidence diverge after a counterexample', () => {
  const { online } = stream('train a w e2e4\ntrain b w d2d4\ntest c w d2d4');
  const norm = 1/20 + 2 * 0.5/11;
  const uniform = 0.98 * (1/20) / norm + 0.02/3;
  const other = 0.98 * (0.5/11) / norm + 0.02/3;
  near(online.mixture.logLoss, -Math.log(uniform/20 + other*(1.5/12 + 1.5/11.85)));
  assert.equal(online.mixture.top1, 1);
});

test('unseen contexts stay isolated and training never resumes', () => {
  const r = stream('train a b e2e4 e7e5\ntest b b d2d4 d7d5');
  assert.equal(r.online.contexts, 2);
  assert.equal(r.online.covered, 0);
  assert.deepEqual(r.online.mixture, r.uniform);
  run('test a w d2d4\ntrain b w d2d4', false, ['--online']);
  run('test a w d2d4', false, ['--onlien']);
});

test('new evidence can overturn a long-running preference', () => {
  const rows = Array.from({ length: 180 }, (_, i) =>
    i < 150 ? 'train ' + i + ' w e2e4' : 'test ' + i + ' w d2d4').join('\n');
  const { online } = stream(rows);
  assert.equal(online.expanding.top1, 0);
  assert(online.mixture.top1 > 0.5);
  assert(online.mixture.logLoss < online.expanding.logLoss);
});

test('drift support counts only prior visits to the exact position', () => {
  const rows = Array.from({length: 20}, (_, i) => 'test a' + i + ' w e2e4');
  const early = stream(rows.join('\n')).online.drift;
  assert.equal(early.eligible, 0);
  rows.push('test b b e2e4 e7e5', 'test c w e2e4');
  const report = stream(rows.join('\n')).online.drift;
  assert.equal(report.eligible, 1);
  assert.equal(report.flaggedContexts, 0);
  assert.equal(report.firstDecision, null);
});

test('a persistent switch flags once without changing the forecast stream', () => {
  const rows = Array.from({length: 80}, (_, i) => 'train a' + i + ' w e2e4');
  rows.push('test early w g1f3');
  assert.equal(stream(rows.join('\n')).online.drift.firstDecision, null);
  for (let i = 0; i < 19; ++i) rows.push('test b' + i + ' w g1f3');
  const r = stream(rows.join('\n'));
  assert.equal(r.online.drift.firstDecision, 3);
  assert.deepEqual(r.online.guardedDrift, {eligible: 20, flaggedContexts: 1, firstDecision: 5});
  assert.equal(r.online.drift.flaggedContexts, 1);
  assert.equal(r.online.drift.eligible, 20);
  assert.equal(r.online.expanding.top1, 0);
  assert.equal(r.adaptive.top1, 0);
  assert(r.online.driftUs.p95 >= r.online.driftUs.median);
});

test('one surprise cannot trip the monitor even with extensive history', () => {
  const rows = Array.from({length: 1200}, (_, i) => 'train a' + i + ' w e2e4');
  rows.push('test counterexample w d2d4');
  assert.equal(stream(rows.join('\n')).online.drift.flaggedContexts, 0);
});

test('default temperature is the calibrated 1.1 (and overridable)', () => {
  const cmd = process.platform === 'win32' ? './holdout.exe' : './holdout';
  const input = 'train a w e2e4\ntest b w e2e4 c7c5';
  const env = { ...process.env };
  delete env.TRITIUM_HOLDOUT_TEMP;
  const d = JSON.parse(spawnSync(cmd, [], { input, encoding: 'utf8', env }).stdout);
  const one = JSON.parse(spawnSync(cmd, [], { input, encoding: 'utf8', env: { ...env, TRITIUM_HOLDOUT_TEMP: '1.0' } }).stdout);
  const oneOne = JSON.parse(spawnSync(cmd, [], { input, encoding: 'utf8', env: { ...env, TRITIUM_HOLDOUT_TEMP: '1.1' } }).stdout);
  assert.equal(d.adaptive.logLoss, oneOne.adaptive.logLoss);
  assert.ok(Math.abs(d.adaptive.logLoss - one.adaptive.logLoss) > 1e-9);
});

test('extreme sharpening keeps ties equal and unseen replies finite', () => {
  const history = 'train a w e2e4\ntrain b w d2d4\n';
  const tie = run(history + 'test c w e2e4', true, [], '10000');
  near(tie.adaptive.logLoss, Math.log(2));
  const unseen = run(history + 'test c w c2c4', true, ['--online'], '10000');
  assert(Number.isFinite(unseen.adaptive.logLoss) && unseen.adaptive.logLoss > 700);
  near(unseen.online.expanding.logLoss, unseen.adaptive.logLoss);
});
