import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryMobileCoordinator } from '../tools/fusion_mobile_coordinator.mjs';

const registration = {
  schema: 'fusion.mobile.worker.v1', deviceKey: 'pk', appVersion: '0.1.0', platform: 'ios',
  capabilities: ['selfplay'], profiles: ['eco'], consent: { compute: true, network: true },
};
const task = {
  schema: 'fusion.mobile.task.v1', taskId: 'task-1', kind: 'selfplay', protocolVersion: 'fusion-mobile-v1',
  model: { sha256: 'a'.repeat(64), url: 'https://example.org/model.bin', bytes: 30905920 },
  payload: { url: 'https://example.org/task.json', sha256: 'b'.repeat(64), bytes: 10 },
  leaseId: 'dummy', nonce: 'dummy', issuedAt: '2026-01-01T00:00:00Z', expiresAt: '2026-02-01T00:00:00Z',
  limits: { maxPositions: 1, maxSeconds: 10, maxMemoryBytes: 100 }, signature: 'dummy',
};
test('mobile reference coordinator: register -> lease -> submit -> duplicate rejected', () => {
  const c = new MemoryMobileCoordinator({ now: () => Date.parse('2026-12-22T00:00:00Z') });
  const reg = c.register(registration); c.enqueue(task);
  const lease = c.leaseNext(reg.workerToken); assert.ok(lease); assert.equal(lease.taskId, 'task-1');
  const res = { schema: 'fusion.mobile.result.v1', taskId: 'task-1', leaseId: lease.leaseId,
    workerId: reg.workerId, nonce: lease.nonce, status: 'ok', resultSha256: 'c'.repeat(64), resultBytes: 10,
    startedAt: '2026-12-22T00:00:00Z', finishedAt: '2026-12-22T00:00:01Z', metrics: { positions: 1, seconds: 1 } };
  assert.equal(c.submitResult(reg.workerToken, res).acceptedForValidation, true);
  assert.equal(c.submitResult(reg.workerToken, res).duplicate, true);
  assert.equal(c.leaseNext(reg.workerToken), null);
});
test('mobile reference coordinator rejects wrong nonce/worker token', () => {
  const c = new MemoryMobileCoordinator(); const reg = c.register(registration); c.enqueue(task);
  const lease = c.leaseNext(reg.workerToken);
  const res = { schema: 'fusion.mobile.result.v1', taskId: 'task-1', leaseId: lease.leaseId,
    workerId: reg.workerId, nonce: lease.nonce, status: 'ok', resultSha256: 'c'.repeat(64), resultBytes: 10,
    startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(), metrics: { positions: 1 } };
  assert.throws(() => c.submitResult('bad-token', res), /unauthorized/);
  assert.throws(() => c.submitResult(reg.workerToken, { ...res, nonce: 'wrong' }), /lease\/nonce/);
});
