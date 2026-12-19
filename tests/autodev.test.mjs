import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const cli = path.resolve('tools/autodev.mjs');
const SRC = 'DEFINE_PARAM_S(QsFpMargin, 156, 14);';
const DST = 'DEFINE_PARAM_S(QsFpMargin, 155, 14);';

test('analyze reports milestones and repository stats', () => {
  const r = spawnSync(process.execPath, [cli, 'analyze'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.milestones.total, 24);
  assert.ok(j.milestones.byStatus.complete >= 2);
  assert.ok(j.source.files > 10);
  assert.ok(j.tests.cppSuites > 10);
});

test('selfmod applies a whitelisted change and reverts on failed verification', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'autodev-'));
  try {
    mkdirSync(path.join(root, 'src'), { recursive: true });
    const work = path.join(root, 'src', 'search.cpp');
    copyFileSync(path.resolve('src/search.cpp'), work);
    const env = { ...process.env, AUTODEV_ROOT: root };

    let r = spawnSync(process.execPath, [cli, 'selfmod', '--file', 'src/search.cpp',
      '--from', SRC, '--to', DST, '--verify', 'node -e "process.exit(0)"'],
      { env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(readFileSync(work, 'utf8').includes(DST));

    r = spawnSync(process.execPath, [cli, 'undo'], { env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(readFileSync(work, 'utf8').includes(SRC), 'undo restores the original');

    copyFileSync(path.resolve('src/search.cpp'), work); // reset
    r = spawnSync(process.execPath, [cli, 'selfmod', '--file', 'src/search.cpp',
      '--from', SRC, '--to', DST, '--verify', 'node -e "process.exit(1)"'],
      { env, encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.ok(readFileSync(work, 'utf8').includes(SRC), 'failed verification must revert');
    assert.ok(!readFileSync(work, 'utf8').includes(DST));

    r = spawnSync(process.execPath, [cli, 'selfmod', '--file', 'src/evaluate.cpp',
      '--from', 'x', '--to', 'y', '--verify', 'node -e "process.exit(0)"'],
      { env, encoding: 'utf8' });
    assert.equal(r.status, 1, 'non-whitelisted files must be rejected');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('proposals and history emit JSON', () => {
  let r = spawnSync(process.execPath, [cli, 'proposals'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const p = JSON.parse(r.stdout);
  assert.ok(Array.isArray(p.todoMarkers));
  r = spawnSync(process.execPath, [cli, 'history'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(Array.isArray(JSON.parse(r.stdout)));
});

test('selfmod --dry-run leaves the file unchanged', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'autodev-'));
  try {
    mkdirSync(path.join(root, 'src'), { recursive: true });
    const work = path.join(root, 'src', 'search.cpp');
    copyFileSync(path.resolve('src/search.cpp'), work);
    const before = readFileSync(work, 'utf8');
    const r = spawnSync(process.execPath, [cli, 'selfmod', '--file', 'src/search.cpp',
      '--from', SRC, '--to', DST, '--verify', 'node -e "process.exit(0)"', '--dry-run'],
      { env: { ...process.env, AUTODEV_ROOT: root }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(readFileSync(work, 'utf8'), before);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('milestones reports dependency readiness', () => {
  const r = spawnSync(process.execPath, [cli, 'milestones'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const m = JSON.parse(r.stdout);
  assert.ok(m.length >= 20);
  assert.ok(m.every(x => typeof x.ready === 'boolean'));
  assert.ok(m.every(x => ['complete', 'inProgress', 'notStarted'].includes(x.state)));
});

test('queue add and list in a temp root', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'autodev-'));
  try {
    const env = { ...process.env, AUTODEV_ROOT: root };
    let r = spawnSync(process.execPath, [cli, 'queue', 'add', 'experiment', 'core-gate'],
      { env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    r = spawnSync(process.execPath, [cli, 'queue', 'list'], { env, encoding: 'utf8' });
    const q = JSON.parse(r.stdout);
    assert.equal(q.length, 1);
    assert.equal(q[0].kind, 'experiment');
    assert.equal(q[0].arg, 'core-gate');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

