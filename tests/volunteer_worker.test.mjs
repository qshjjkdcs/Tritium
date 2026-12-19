import test from 'node:test';
import assert from 'node:assert/strict';
import { VolunteerCoordinator } from '../tools/volunteer.mjs';
import { VolunteerWorker, CpuBudget, runWhitelistedTask } from '../tools/volunteer_worker.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, ms = 3000) {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error('timeout');
    await sleep(5);
  }
}

test('CpuBudget clamps values and computes the duty-cycle rest', () => {
  const b = new CpuBudget({ cores: 999, percent: 50 });
  assert.equal(b.cores, b.totalCores);
  assert.equal(b.percent, 50);
  assert.equal(b.restAfter(100), 100);
  b.set(0, 999);
  assert.equal(b.cores, 1);
  assert.equal(b.percent, 100);
  assert.equal(b.restAfter(100), 0);
  b.set(2, 25);
  assert.equal(b.restAfter(100), 300);
});

test('worker runs a whitelisted hash task and submits the result', async () => {
  const c = new VolunteerCoordinator({ leaseMs: 5000 });
  const id = c.submit({ kind: 'hash-v1', payload: { iterations: 2000, seed: 3 }, replicas: 1 });
  const w = new VolunteerWorker(c, { workerId: 'w1', cores: 1, percent: 100 });
  w.start();
  await waitFor(() => c.tasks.get(id).status === 'done');
  w.stop();
  assert.equal(c.tasks.get(id).status, 'done');
  assert.match(c.tasks.get(id).accepted.digest, /^[0-9a-f]+$/);
  assert.equal(c.tasks.get(id).accepted.iterations, 2000);
  assert.ok(w.stats.completed >= 1);
});

test('two workers provide the redundant agreement', async () => {
  const c = new VolunteerCoordinator({ leaseMs: 5000 });
  const id = c.submit({ kind: 'hash-v1', payload: { iterations: 500, seed: 9 }, replicas: 2 });
  const w1 = new VolunteerWorker(c, { workerId: 'w1' });
  const w2 = new VolunteerWorker(c, { workerId: 'w2' });
  w1.start();
  w2.start();
  await waitFor(() => c.tasks.get(id).status === 'done');
  w1.stop();
  w2.stop();
  assert.equal(Object.keys(c.tasks.get(id).results).length, 2);
});

test('pause stops leasing and resume continues', async () => {
  const c = new VolunteerCoordinator({ leaseMs: 5000 });
  const id = c.submit({ kind: 'noop', replicas: 1 });
  const w = new VolunteerWorker(c, { workerId: 'w' });
  w.pause();
  w.start();
  await sleep(120);
  assert.equal(c.tasks.get(id).status, 'queued');
  assert.equal(w.stats.leased, 0);
  w.resume();
  await waitFor(() => c.tasks.get(id).status === 'done');
  w.stop();
});

test('only whitelisted task kinds execute', () => {
  assert.throws(() => runWhitelistedTask({ kind: 'rm -rf /', payload: {} }), /not whitelisted/);
  assert.deepEqual(runWhitelistedTask({ kind: 'noop', payload: {} }), { ok: true });
});

test('audit #49: setBudget does not duplicate worker loops', async () => {
  const c = new VolunteerCoordinator({ leaseMs: 5000 });
  const w = new VolunteerWorker(c, { workerId: 'w-gen', cores: 1, percent: 100 });
  w.start();
  await sleep(60);
  assert.equal(w._active, 1);
  w.setBudget(2, 100);
  await sleep(100);
  assert.equal(w._active, 2);
  w.setBudget(1, 100);
  await sleep(100);
  assert.equal(w._active, 1);
  w.stop();
  await sleep(80);
  assert.equal(w._active, 0);
});
