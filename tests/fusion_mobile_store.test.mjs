import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DurableMobileCoordinator } from '../tools/fusion_mobile_store.mjs';
import { verifyMobileTask } from '../tools/fusion_mobile_signing.mjs';

const nowMs = Date.parse('2026-12-22T00:00:00Z');
const registration = {
  schema: 'fusion.mobile.worker.v1', deviceKey: 'pk', appVersion: '0.1.0', platform: 'ios',
  capabilities: ['position-eval'], profiles: ['eco'], consent: { compute: true, network: true },
};
const task = {
  schema: 'fusion.mobile.task.v1', taskId: 'task-1', kind: 'position-eval', protocolVersion: 'fusion-mobile-v1',
  model: { sha256: 'a'.repeat(64), url: 'https://example.org/model.bin', bytes: 30905920 },
  payload: { url: 'https://example.org/task.json', sha256: 'b'.repeat(64), bytes: 10 },
  leaseId: 'dummy', nonce: 'dummy', issuedAt: '2026-01-01T00:00:00Z', expiresAt: '2026-02-01T00:00:00Z',
  limits: { maxPositions: 1, maxSeconds: 10, maxMemoryBytes: 100 }, signature: 'dummy',
};

test('durable coordinator persists state and result objects across restart', () => {
  const root = mkdtempSync(join(tmpdir(), 'fusion-mobile-store-'));
  try {
    const c = new DurableMobileCoordinator({ rootDir: root, now: () => nowMs });
    const reg = c.register(registration);
    assert.equal(readFileSync(join(root, 'state.json'), 'utf8').includes(reg.workerToken), false);
    c.enqueue(task);
    const lease = c.leaseNext(reg.workerToken);
    assert.ok(lease);
    const payload = Buffer.from('result-bytes-for-content-address');
    const hash = createHash('sha256').update(payload).digest('hex');
    const res = {
      schema: 'fusion.mobile.result.v1', taskId: 'task-1', leaseId: lease.leaseId,
      workerId: reg.workerId, nonce: lease.nonce, status: 'ok', resultSha256: hash,
      resultBytes: payload.length, startedAt: new Date(nowMs).toISOString(),
      finishedAt: new Date(nowMs + 1000).toISOString(), metrics: { positions: 1, seconds: 1 },
    };
    assert.equal(c.submitResult(reg.workerToken, res, payload).acceptedForValidation, true);
    assert.deepEqual(readFileSync(join(root, 'objects', hash)), payload);
    assert.ok(existsSync(join(root, 'state.json')));

    const restarted = new DurableMobileCoordinator({ rootDir: root, now: () => nowMs });
    assert.equal(restarted.submitResult(reg.workerToken, res, payload).duplicate, true);
    assert.equal(restarted.leaseNext(reg.workerToken), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('durable coordinator rejects tampered result bytes and does not store them', () => {
  const root = mkdtempSync(join(tmpdir(), 'fusion-mobile-store-'));
  try {
    const c = new DurableMobileCoordinator({ rootDir: root, now: () => nowMs });
    const reg = c.register(registration); c.enqueue(task);
    const lease = c.leaseNext(reg.workerToken);
    const payload = Buffer.from('good');
    const res = {
      schema: 'fusion.mobile.result.v1', taskId: 'task-1', leaseId: lease.leaseId,
      workerId: reg.workerId, nonce: lease.nonce, status: 'ok',
      resultSha256: createHash('sha256').update(payload).digest('hex'), resultBytes: payload.length,
      startedAt: new Date(nowMs).toISOString(), finishedAt: new Date(nowMs + 1).toISOString(),
      metrics: { positions: 1, seconds: 1 },
    };
    assert.throws(() => c.submitResult(reg.workerToken, res, Buffer.from('evil')), /integrity mismatch/);
    assert.equal(existsSync(join(root, 'objects', res.resultSha256)), false);
    assert.equal(c.submitResult(reg.workerToken, res, payload).acceptedForValidation, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('durable coordinator signs leases with configured Ed25519 task key', () => {
  const root = mkdtempSync(join(tmpdir(), 'fusion-mobile-store-'));
  try {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const c = new DurableMobileCoordinator({ rootDir: root, now: () => nowMs, taskSigningKey: privateKey });
    const reg = c.register(registration); c.enqueue(task);
    const lease = c.leaseNext(reg.workerToken);
    assert.equal(verifyMobileTask(lease, publicKey).ok, true);
    lease.limits.maxPositions = 2;
    assert.equal(verifyMobileTask(lease, publicKey).ok, false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('expired durable lease is reclaimed and reissued; old nonce no longer valid', () => {
  const root = mkdtempSync(join(tmpdir(), 'fusion-mobile-store-'));
  try {
    let clock = nowMs;
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const c = new DurableMobileCoordinator({ rootDir: root, now: () => clock, taskSigningKey: privateKey });
    const reg = c.register(registration); c.enqueue(task);
    const first = c.leaseNext(reg.workerToken);
    clock += 3600001;
    assert.equal(c.reclaimExpiredLeases(), 1);
    const second = c.leaseNext(reg.workerToken);
    assert.ok(second);
    assert.notEqual(second.leaseId, first.leaseId);
    assert.notEqual(second.nonce, first.nonce);
    assert.equal(verifyMobileTask(second, publicKey).ok, true);
    assert.equal(c.state.tasks[task.taskId].attempts, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('submitted result review persists accepted/rejected decisions and subsequent replay is duplicate', () => {
  const root = mkdtempSync(join(tmpdir(), 'fusion-mobile-store-'));
  try {
    const c = new DurableMobileCoordinator({ rootDir: root, now: () => nowMs });
    const reg = c.register(registration); c.enqueue(task);
    const lease = c.leaseNext(reg.workerToken);
    const payload = Buffer.from('review-me');
    const res = {
      schema: 'fusion.mobile.result.v1', taskId: 'task-1', leaseId: lease.leaseId,
      workerId: reg.workerId, nonce: lease.nonce, status: 'ok',
      resultSha256: createHash('sha256').update(payload).digest('hex'), resultBytes: payload.length,
      startedAt: new Date(nowMs).toISOString(), finishedAt: new Date(nowMs + 1).toISOString(),
      metrics: { positions: 1, seconds: 1 },
    };
    assert.equal(c.submitResult(reg.workerToken, res, payload).acceptedForValidation, true);
    assert.throws(() => c.reviewResult('task-1', 'maybe'), /decision/);
    c.reviewResult('task-1', 'rejected', 'validation-failed');
    assert.equal(c.state.tasks['task-1'].state, 'rejected');
    const restarted = new DurableMobileCoordinator({ rootDir: root, now: () => nowMs });
    assert.equal(restarted.state.tasks['task-1'].state, 'rejected');
    assert.equal(restarted.state.tasks['task-1'].review.reason, 'validation-failed');
    assert.equal(restarted.submitResult(reg.workerToken, res, payload).duplicate, true);
    assert.throws(() => restarted.reviewResult('task-1', 'accepted'), /not awaiting review/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
