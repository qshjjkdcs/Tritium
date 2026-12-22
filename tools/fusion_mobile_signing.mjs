// Ed25519 task-manifest signing for the Fusion Mobile worker protocol.
// Canonical JSON is a deterministic subset (sorted object keys); production should
// pin a published canonicalization profile and key rotation policy.
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { validateMobileTask } from './fusion_mobile_protocol.mjs';

export function canonicalJson(value) {
  if (value === null) return 'null';
  if (typeof value === 'number') { if (!Number.isFinite(value)) throw new TypeError('non-finite number'); return JSON.stringify(value); }
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (typeof value === 'object') {
    const keys = Object.keys(value).filter(k => value[k] !== undefined).sort();
    return '{' + keys.map(k => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
  }
  throw new TypeError('unsupported canonical JSON value');
}

export function signMobileTask(manifest, privateKey) {
  const v = validateMobileTask(manifest); if (!v.ok) throw new Error('invalid task: ' + v.errors.join(','));
  const { signature, ...unsigned } = manifest;
  const sig = sign(null, Buffer.from(canonicalJson(unsigned)), privateKey).toString('base64url');
  return { ...unsigned, signature: sig };
}

export function verifyMobileTaskSignature(manifest, publicKey) {
  if (!manifest || typeof manifest.signature !== 'string') return false;
  const { signature, ...unsigned } = manifest;
  try {
    return verify(null, Buffer.from(canonicalJson(unsigned)), publicKey, Buffer.from(signature, 'base64url'));
  } catch { return false; }
}

export function verifyMobileTask(manifest, publicKey) {
  const v = validateMobileTask(manifest);
  if (!v.ok || !verifyMobileTaskSignature(manifest, publicKey)) return { ok: false, errors: v.ok ? ['signature'] : v.errors };
  return { ok: true, errors: [] };
}

export { createPrivateKey, createPublicKey };
