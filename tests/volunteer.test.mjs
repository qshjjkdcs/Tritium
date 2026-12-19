import test from 'node:test';
import assert from 'node:assert/strict';
import { VolunteerCoordinator } from '../tools/volunteer.mjs';

test('lease -> redundant agreeing results become accepted', () => {
  const c = new VolunteerCoordinator({ leaseMs: 1000 });
  const id = c.submit({ kind: 'bench-digest', payload: { seed: 1 }, replicas: 2 });
  const t1 = c.lease('w1', [], 0);
  assert.equal(t1.id, id);
  assert.deepEqual(c.submitResult('w1', id, { nodes: 10 }, 0), { accepted: false, reason: 'pending' });
  const t2 = c.lease('w2', [], 0);
  assert.equal(t2.id, id);
  assert.deepEqual(c.submitResult('w2', id, { nodes: 10 }, 0), { accepted: true });
  assert.equal(c.tasks.get(id).status, 'done');
  assert.deepEqual(c.summary(), { total: 1, queued: 0, leased: 0, done: 1, disputed: 0 });
});

test('lease expiry re-queues and heartbeat extends', () => {
  const c = new VolunteerCoordinator({ leaseMs: 100 });
  const id = c.submit({ kind: 'k', replicas: 1 });
  assert.equal(c.lease('w1', [], 0).id, id);
  assert.equal(c.heartbeat('w1', id, 50), true);
  c.expire(120);
  assert.equal(c.tasks.get(id).status, 'leased'); // extended to 150
  c.expire(151);
  assert.equal(c.tasks.get(id).status, 'queued');
  assert.equal(c.lease('w2', [], 151).id, id);
});

test('disagreement is disputed and further results rejected', () => {
  const c = new VolunteerCoordinator({ leaseMs: 1000 });
  const id = c.submit({ kind: 'k', replicas: 2 });
  c.lease('w1', [], 0);
  c.submitResult('w1', id, { v: 1 }, 0);
  c.lease('w2', [], 0);
  const r = c.submitResult('w2', id, { v: 2 }, 0);
  assert.equal(r.reason, 'disputed');
  assert.equal(c.tasks.get(id).status, 'disputed');
  assert.equal(c.lease('w3', [], 0), null);
});

test('idempotent resubmission and a worker is not re-offered its own result', () => {
  const c = new VolunteerCoordinator({ leaseMs: 1000 });
  const id = c.submit({ kind: 'k', replicas: 2 });
  c.lease('w1', [], 0);
  c.submitResult('w1', id, { v: 1 }, 0);
  assert.equal(c.lease('w1', [], 0), null); // must come from another worker
  c.lease('w2', [], 0);
  assert.equal(c.submitResult('w2', id, { v: 1 }, 0).accepted, true);
  assert.deepEqual(c.submitResult('w1', id, { v: 1 }, 0), { accepted: true, reason: 'idempotent' });
  assert.equal(c.submitResult('w1', id, { v: 9 }, 0).accepted, false);
});

test('capability-aware leasing and no-lease rejection', () => {
  const c = new VolunteerCoordinator({ leaseMs: 1000 });
  const id = c.submit({ kind: 'k', requires: ['avx2'] });
  const other = c.submit({ kind: 'k2' });
  assert.equal(c.lease('w1', ['sse2'], 0).id, other);
  const t = c.lease('w1', ['avx2'], 0);
  assert.equal(t.id, id);
  assert.equal(c.submitResult('w2', id, { v: 1 }, 0).reason, 'no lease');
});

test('audit #49: results from an expired lease are rejected and the task requeued', () => {
  const c = new VolunteerCoordinator({ leaseMs: 100 });
  const id = c.submit({ kind: 'noop', replicas: 1 });
  assert.equal(c.lease('w1', [], 0).id, id);
  const r = c.submitResult('w1', id, { ok: true }, 200);
  assert.equal(r.accepted, false);
  assert.equal(r.reason, 'lease expired');
  assert.equal(c.tasks.get(id).status, 'queued');
  assert.equal(Object.keys(c.tasks.get(id).results).length, 0);
  assert.equal(c.lease('w2', [], 200).id, id);
  assert.equal(c.submitResult('w2', id, { ok: true }, 250).accepted, true);
});
