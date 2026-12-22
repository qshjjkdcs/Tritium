import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { canonicalJson, signMobileTask, verifyMobileTask, verifyMobileTaskSignature } from '../tools/fusion_mobile_signing.mjs';

const base = {
  schema: 'fusion.mobile.task.v1', taskId: 'task-sign-1', kind: 'position-eval', protocolVersion: 'fusion-mobile-v1',
  model: { sha256: 'a'.repeat(64), url: 'https://example.org/model.bin', bytes: 30905920 },
  payload: { url: 'https://example.org/task.json', sha256: 'b'.repeat(64), bytes: 10 },
  leaseId: 'lease-1', nonce: 'nonce-1', issuedAt: '2026-12-22T00:00:00Z', expiresAt: '2026-12-22T01:00:00Z',
  limits: { maxPositions: 10, maxSeconds: 30, maxMemoryBytes: 1000 }, signature: 'placeholder',
};

test('canonical JSON is key-order deterministic and handles nested values', () => {
  assert.equal(canonicalJson({ b: 1, a: { d: 2, c: [3, true, null] } }), '{"a":{"c":[3,true,null],"d":2},"b":1}');
  assert.equal(canonicalJson({ a: 1, b: 2 }), canonicalJson({ b: 2, a: 1 }));
});

test('signed task verifies; tampering field/limits/model invalidates signature', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const signed = signMobileTask(base, privateKey);
  assert.equal(typeof signed.signature, 'string');
  assert.equal(verifyMobileTask(signed, publicKey).ok, true);
  assert.equal(verifyMobileTaskSignature(signed, publicKey), true);
  for (const mutate of [
    t => { t.kind = 'selfplay'; },
    t => { t.limits.maxPositions = 11; },
    t => { t.model.sha256 = 'c'.repeat(64); },
    t => { t.taskId = 'other'; },
  ]) {
    const copy = structuredClone(signed); mutate(copy);
    assert.equal(verifyMobileTask(copy, publicKey).ok, false);
  }
});

test('different key or malformed signature rejected', () => {
  const a = generateKeyPairSync('ed25519'); const b = generateKeyPairSync('ed25519');
  const signed = signMobileTask(base, a.privateKey);
  assert.equal(verifyMobileTask(signed, b.publicKey).ok, false);
  assert.equal(verifyMobileTask({ ...signed, signature: 'bad' }, a.publicKey).ok, false);
  assert.equal(verifyMobileTask({ ...signed, signature: '' }, a.publicKey).ok, false);
});
