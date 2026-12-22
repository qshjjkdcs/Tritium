// Shape validation for the DRAFT Fusion Mobile worker protocol v1.
// This validates untrusted metadata before a worker accepts a task; it does not replace
// signature verification (Ed25519 over canonical manifest) on the real server/client.
export const MOBILE_TASK_KINDS = ['selfplay', 'position-eval', 'engine-match', 'search-test', 'opening-analysis', 'tactical-analysis'];
export const hex64 = /^[a-f0-9]{64}$/;

export function validateMobileTask(t) {
  const e = [];
  if (!t || typeof t !== 'object') return { ok: false, errors: ['not an object'] };
  if (t.schema !== 'fusion.mobile.task.v1') e.push('schema');
  if (t.protocolVersion !== 'fusion-mobile-v1') e.push('protocolVersion');
  if (!t.taskId || typeof t.taskId !== 'string' || t.taskId.length > 128) e.push('taskId');
  if (!MOBILE_TASK_KINDS.includes(t.kind)) e.push('kind not compiled-in');
  if (!t.leaseId || !t.nonce || !t.signature) e.push('leaseId/nonce/signature required');
  if (!t.model || !hex64.test(t.model.sha256 || '') || !/^https:\/\//.test(t.model.url || '')) e.push('model');
  if (!t.payload || !hex64.test(t.payload.sha256 || '') || !Number.isSafeInteger(t.payload.bytes) || t.payload.bytes < 0) e.push('payload integrity');
  const issued = Date.parse(t.issuedAt || ''), expires = Date.parse(t.expiresAt || '');
  if (!Number.isFinite(issued) || !Number.isFinite(expires) || expires <= issued) e.push('timestamps');
  if (!t.limits || !Number.isFinite(t.limits.maxPositions) || !Number.isFinite(t.limits.maxSeconds) || !Number.isFinite(t.limits.maxMemoryBytes)) e.push('limits');
  if (t.limits && (!Number.isFinite(t.limits.maxPositions) || t.limits.maxPositions < 0)) e.push('maxPositions');
  // Reject URL/handler fields that would imply downloading executable code.
  for (const k of ['executable', 'script', 'command', 'binary', 'moduleUrl']) if (k in t) e.push('forbidden field ' + k);
  if (t.payload && Object.keys(t.payload).some(k => /\.(exe|dll|dylib|so|sh|ps1|bat)$/i.test(k))) e.push('forbidden executable payload');
  return { ok: e.length === 0, errors: e };
}

export function validateMobileResult(r) {
  const e = [];
  if (!r || typeof r !== 'object') return { ok: false, errors: ['not an object'] };
  if (r.schema !== 'fusion.mobile.result.v1') e.push('schema');
  for (const k of ['taskId', 'leaseId', 'workerId', 'nonce']) if (!r[k] || typeof r[k] !== 'string') e.push(k);
  if (!['ok', 'failed', 'cancelled', 'expired'].includes(r.status)) e.push('status');
  if (r.status === 'ok') {
    if (!hex64.test(r.resultSha256 || '') || !Number.isSafeInteger(r.resultBytes) || r.resultBytes <= 0) e.push('result integrity');
    if (!r.metrics || !Number.isFinite(r.metrics.positions) || r.metrics.positions < 0) e.push('metrics.positions');
  }
  if (r.status !== 'ok' && !r.error) e.push('error required for non-ok result');
  if (!Number.isFinite(Date.parse(r.startedAt || '')) || !Number.isFinite(Date.parse(r.finishedAt || ''))) e.push('timestamps');
  return { ok: e.length === 0, errors: e };
}

export function validateMobileRegistration(r) {
  const e = [];
  if (!r || typeof r !== 'object') return { ok: false, errors: ['not an object'] };
  if (r.schema !== 'fusion.mobile.worker.v1') e.push('schema');
  if (!r.deviceKey || !r.appVersion || r.platform !== 'ios') e.push('identity/platform');
  if (!Array.isArray(r.capabilities) || r.capabilities.some(x => !MOBILE_TASK_KINDS.includes(x))) e.push('capabilities');
  if (!Array.isArray(r.profiles) || r.profiles.some(x => !['eco', 'balanced', 'custom'].includes(x))) e.push('profiles');
  if (!r.consent || typeof r.consent.compute !== 'boolean' || typeof r.consent.network !== 'boolean') e.push('consent');
  return { ok: e.length === 0, errors: e };
}
