import test from 'node:test';
import assert from 'node:assert/strict';
import { validateMobileTask, validateMobileResult, validateMobileRegistration } from '../tools/fusion_mobile_protocol.mjs';

const task = () => ({
  schema: 'fusion.mobile.task.v1', taskId: '018f-uuid', kind: 'selfplay', protocolVersion: 'fusion-mobile-v1',
  model: { sha256: 'a'.repeat(64), url: 'https://example.org/model.bin', bytes: 30905920 },
  payload: { url: 'https://example.org/task.json', sha256: 'b'.repeat(64), bytes: 100 },
  leaseId: 'lease', nonce: 'nonce', issuedAt: '2026-12-22T00:00:00Z', expiresAt: '2026-12-22T01:00:00Z',
  limits: { maxPositions: 200, maxSeconds: 180, maxMemoryBytes: 536870912 }, signature: 'signed',
});
const result = () => ({
  schema: 'fusion.mobile.result.v1', taskId: '018f-uuid', leaseId: 'lease', workerId: 'worker',
  nonce: 'nonce', status: 'ok', resultSha256: 'c'.repeat(64), resultBytes: 10,
  startedAt: '2026-12-22T00:00:00Z', finishedAt: '2026-12-22T00:00:10Z',
  metrics: { positions: 200, seconds: 10, backend: 'cpu', deviceProfile: 'iPhoneXS-A12-Eco' },
});
test('mobile task envelope validates', () => { assert.equal(validateMobileTask(task()).ok, true); });
test('rejects uncompiled task kind and executable fields', () => {
  const a = task(); a.kind = 'run-shell'; assert.equal(validateMobileTask(a).ok, false);
  const b = task(); b.executable = 'x'; assert.equal(validateMobileTask(b).ok, false);
  const c = task(); c.payload['evil.exe'] = 'x'; assert.equal(validateMobileTask(c).ok, false);
});
test('result requires integrity for ok and error for non-ok', () => {
  assert.equal(validateMobileResult(result()).ok, true);
  const a = result(); delete a.resultSha256; assert.equal(validateMobileResult(a).ok, false);
  const b = result(); b.status = 'failed'; assert.equal(validateMobileResult(b).ok, false);
  b.error = 'thermal'; assert.equal(validateMobileResult(b).ok, true);
});
test('worker registration restricts profiles and capabilities', () => {
  const r = { schema: 'fusion.mobile.worker.v1', deviceKey: 'k', appVersion: '0.1', platform: 'ios',
    capabilities: ['selfplay'], profiles: ['eco'], consent: { compute: true, network: true } };
  assert.equal(validateMobileRegistration(r).ok, true);
  assert.equal(validateMobileRegistration({ ...r, profiles: ['performance'] }).ok, false);
  assert.equal(validateMobileRegistration({ ...r, capabilities: ['run-shell'] }).ok, false);
});
