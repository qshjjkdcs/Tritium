import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryMobileCoordinator } from '../tools/fusion_mobile_coordinator.mjs';
import { DurableMobileCoordinator } from '../tools/fusion_mobile_store.mjs';
import { verifyMobileTask } from '../tools/fusion_mobile_signing.mjs';
import { listenMobileApi } from '../tools/fusion_mobile_api.mjs';

const registration = {
  schema: 'fusion.mobile.worker.v1', deviceKey: 'pk', appVersion: '0.1.0', platform: 'ios',
  capabilities: ['position-eval'], profiles: ['eco'], consent: { compute: true, network: true },
};
const task = {
  schema: 'fusion.mobile.task.v1', taskId: 'task-http-1', kind: 'position-eval', protocolVersion: 'fusion-mobile-v1',
  model: { sha256: 'a'.repeat(64), url: 'https://example.org/model.bin', bytes: 30905920 },
  payload: { url: 'https://example.org/task.json', sha256: 'b'.repeat(64), bytes: 10 },
  leaseId: 'dummy', nonce: 'dummy', issuedAt: '2026-01-01T00:00:00Z', expiresAt: '2026-02-01T00:00:00Z',
  limits: { maxPositions: 1, maxSeconds: 10, maxMemoryBytes: 100 }, signature: 'dummy',
};

test('local mobile HTTP API register -> lease -> content-addressed submit -> replay/list exhaustion', async () => {
  const coordinator = new MemoryMobileCoordinator();
  const { server, url } = await listenMobileApi(coordinator);
  try {
    const h = await fetch(url + '/health'); assert.equal(h.status, 200);
    let r = await fetch(url + '/api/fusion/v1/workers/register', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(registration),
    });
    assert.equal(r.status, 201); const reg = await r.json();
    coordinator.enqueue(task);
    r = await fetch(url + '/api/fusion/v1/tasks/next', { headers: { Authorization: `Bearer ${reg.workerToken}` } });
    assert.equal(r.status, 200); const lease = await r.json(); assert.equal(lease.taskId, task.taskId);
    const bytes = Buffer.from('http-result-bytes');
    const result = {
      schema: 'fusion.mobile.result.v1', taskId: lease.taskId, leaseId: lease.leaseId,
      workerId: reg.workerId, nonce: lease.nonce, status: 'ok',
      resultSha256: createHash('sha256').update(bytes).digest('hex'), resultBytes: bytes.length,
      startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(), metrics: { positions: 1, seconds: 1 },
    };
    const post = (body) => fetch(url + `/api/fusion/v1/tasks/${lease.taskId}/result`, {
      method: 'POST', headers: { 'content-type': 'application/json', Authorization: `Bearer ${reg.workerToken}` }, body: JSON.stringify(body),
    });
    r = await post({ result, resultBytesBase64: bytes.toString('base64') });
    assert.equal(r.status, 200); assert.equal((await r.json()).acceptedForValidation, true);
    r = await post({ result, resultBytesBase64: bytes.toString('base64') });
    assert.equal(r.status, 200); assert.equal((await r.json()).duplicate, true);
    r = await fetch(url + '/api/fusion/v1/tasks/next', { headers: { Authorization: `Bearer ${reg.workerToken}` } });
    assert.equal(r.status, 204);
    r = await fetch(url + '/api/fusion/v1/tasks/next');
    assert.equal(r.status, 401);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('local mobile HTTP API rejects tampered result object and taskId mismatch', async () => {
  const root = mkdtempSync(join(tmpdir(), 'fusion-mobile-api-'));
  const coordinator = new DurableMobileCoordinator({ rootDir: root });
  const { server, url } = await listenMobileApi(coordinator);
  try {
    let r = await fetch(url + '/api/fusion/v1/workers/register', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(registration),
    });
    const reg = await r.json(); coordinator.enqueue(task);
    r = await fetch(url + '/api/fusion/v1/tasks/next', { headers: { Authorization: `Bearer ${reg.workerToken}` } });
    const lease = await r.json();
    const bytes = Buffer.from('good');
    const result = {
      schema: 'fusion.mobile.result.v1', taskId: lease.taskId, leaseId: lease.leaseId,
      workerId: reg.workerId, nonce: lease.nonce, status: 'ok',
      resultSha256: createHash('sha256').update(bytes).digest('hex'), resultBytes: bytes.length,
      startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(), metrics: { positions: 1, seconds: 1 },
    };
    r = await fetch(url + `/api/fusion/v1/tasks/${lease.taskId}/result`, {
      method: 'POST', headers: { 'content-type': 'application/json', Authorization: `Bearer ${reg.workerToken}` },
      body: JSON.stringify({ result, resultBytesBase64: Buffer.from('evil').toString('base64') }),
    });
    assert.equal(r.status, 400);
    r = await fetch(url + `/api/fusion/v1/tasks/${lease.taskId}/result`, {
      method: 'POST', headers: { 'content-type': 'application/json', Authorization: `Bearer ${reg.workerToken}` },
      body: JSON.stringify({ result: { ...result, taskId: 'wrong' }, resultBytesBase64: bytes.toString('base64') }),
    });
    assert.equal(r.status, 400);
  } finally { await new Promise(resolve => server.close(resolve)); rmSync(root, { recursive: true, force: true }); }
});

test('HTTP lease response is Ed25519-signed and verifies with the coordinator public key', async () => {
  const root = mkdtempSync(join(tmpdir(), 'fusion-mobile-api-'));
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const coordinator = new DurableMobileCoordinator({ rootDir: root, taskSigningKey: privateKey });
  const { server, url } = await listenMobileApi(coordinator);
  try {
    let r = await fetch(url + '/api/fusion/v1/workers/register', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(registration),
    });
    const reg = await r.json(); coordinator.enqueue(task);
    r = await fetch(url + '/api/fusion/v1/tasks/next', { headers: { Authorization: `Bearer ${reg.workerToken}` } });
    const lease = await r.json();
    assert.equal(verifyMobileTask(lease, publicKey).ok, true);
    const tampered = { ...lease, limits: { ...lease.limits, maxPositions: lease.limits.maxPositions + 1 } };
    assert.equal(verifyMobileTask(tampered, publicKey).ok, false);
  } finally { await new Promise(resolve => server.close(resolve)); rmSync(root, { recursive: true, force: true }); }
});

test('local mobile HTTP API rate-limits a worker with 429 and Retry-After', async () => {
  const coordinator = new MemoryMobileCoordinator();
  let clock = 1000000;
  const { server, url } = await listenMobileApi(coordinator, 0, '127.0.0.1', { rateLimitPerMinute: 1, now: () => clock });
  try {
    let r = await fetch(url + '/api/fusion/v1/workers/register', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(registration),
    });
    const reg = await r.json(); coordinator.enqueue(task);
    r = await fetch(url + '/api/fusion/v1/tasks/next', { headers: { Authorization: `Bearer ${reg.workerToken}` } });
    assert.equal(r.status, 200);
    r = await fetch(url + '/api/fusion/v1/tasks/next', { headers: { Authorization: `Bearer ${reg.workerToken}` } });
    assert.equal(r.status, 429);
    assert.equal(r.headers.get('retry-after'), '60');
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('admin HTTP API enqueues a task and records persisted accept review after worker submission', async () => {
  const root = mkdtempSync(join(tmpdir(), 'fusion-mobile-api-'));
  const coordinator = new DurableMobileCoordinator({ rootDir: root });
  const { server, url } = await listenMobileApi(coordinator, 0, '127.0.0.1', { adminToken: 'admin-secret' });
  try {
    let r = await fetch(url + '/api/fusion/v1/workers/register', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(registration),
    });
    const reg = await r.json();
    r = await fetch(url + '/api/fusion/v1/admin/tasks', {
      method: 'POST', headers: { 'content-type': 'application/json', Authorization: `Bearer ${reg.workerToken}` },
      body: JSON.stringify(task),
    });
    assert.equal(r.status, 401);
    r = await fetch(url + '/api/fusion/v1/admin/tasks', {
      method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer admin-secret' },
      body: JSON.stringify(task),
    });
    assert.equal(r.status, 201); assert.equal((await r.json()).taskId, task.taskId);
    r = await fetch(url + '/api/fusion/v1/tasks/next', { headers: { Authorization: `Bearer ${reg.workerToken}` } });
    const lease = await r.json();
    const bytes = Buffer.from('admin-lifecycle');
    const result = {
      schema: 'fusion.mobile.result.v1', taskId: lease.taskId, leaseId: lease.leaseId,
      workerId: reg.workerId, nonce: lease.nonce, status: 'ok',
      resultSha256: createHash('sha256').update(bytes).digest('hex'), resultBytes: bytes.length,
      startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(), metrics: { positions: 1, seconds: 1 },
    };
    r = await fetch(url + `/api/fusion/v1/tasks/${lease.taskId}/result`, {
      method: 'POST', headers: { 'content-type': 'application/json', Authorization: `Bearer ${reg.workerToken}` },
      body: JSON.stringify({ result, resultBytesBase64: bytes.toString('base64') }),
    });
    assert.equal(r.status, 200);
    r = await fetch(url + `/api/fusion/v1/admin/tasks/${lease.taskId}/review`, {
      method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer admin-secret' },
      body: JSON.stringify({ decision: 'accepted', reason: 'test' }),
    });
    assert.equal(r.status, 200); assert.equal((await r.json()).decision, 'accepted');
    assert.equal(coordinator.state.tasks[task.taskId].state, 'accepted');
  } finally { await new Promise(resolve => server.close(resolve)); rmSync(root, { recursive: true, force: true }); }
});
