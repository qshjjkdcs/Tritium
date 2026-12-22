// Durable REFERENCE coordinator for the draft Fusion Mobile protocol.
// Not a production server: placeholder signatures, local JSON state and local files.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { validateMobileRegistration, validateMobileTask, validateMobileResult } from './fusion_mobile_protocol.mjs';
import { signMobileTask } from './fusion_mobile_signing.mjs';

function sha256(bytes) { return createHash('sha256').update(bytes).digest('hex'); }
function tokenKey(token) { return sha256(Buffer.from(String(token))); }

export class DurableMobileCoordinator {
  constructor({ rootDir, now = () => Date.now(), taskSigningKey = null } = {}) {
    if (!rootDir) throw new Error('rootDir required');
    this.rootDir = rootDir; this.objectsDir = join(rootDir, 'objects'); this.stateFile = join(rootDir, 'state.json');
    this.now = now; this.taskSigningKey = taskSigningKey; mkdirSync(this.objectsDir, { recursive: true });
    this.state = this.load();
  }
  load() {
    if (!existsSync(this.stateFile)) return { schema: 'fusion.mobile.store.v1', workers: {}, tokens: {}, tasks: {} };
    const s = JSON.parse(readFileSync(this.stateFile, 'utf8'));
    if (s.schema !== 'fusion.mobile.store.v1' || !s.workers || !s.tokens || !s.tasks) throw new Error('invalid store state');
    return s;
  }
  save() {
    const tmp = this.stateFile + '.tmp';
    writeFileSync(tmp, JSON.stringify(this.state));
    renameSync(tmp, this.stateFile);
  }
  register(registration) {
    const v = validateMobileRegistration(registration); if (!v.ok) throw new Error('invalid registration: ' + v.errors.join(','));
    const workerId = 'w-' + randomUUID(); const workerToken = randomBytes(24).toString('base64url');
    this.state.workers[workerId] = { registration }; this.state.tokens[tokenKey(workerToken)] = workerId; this.save();
    return { workerId, workerToken };
  }
  enqueue(task) {
    const v = validateMobileTask(task); if (!v.ok) throw new Error('invalid task: ' + v.errors.join(','));
    if (this.state.tasks[task.taskId]) throw new Error('duplicate taskId');
    this.state.tasks[task.taskId] = { task: structuredClone(task), state: 'pending' }; this.save();
    return task.taskId;
  }
  reclaimExpiredLeases() {
    let reclaimed = 0;
    for (const entry of Object.values(this.state.tasks)) {
      if (entry.state !== 'leased' || !entry.lease) continue;
      if (this.now() > Date.parse(entry.lease.expiresAt)) {
        entry.state = 'pending'; entry.attempts = (entry.attempts || 0) + 1;
        delete entry.lease; delete entry.workerId; reclaimed++;
      }
    }
    if (reclaimed) this.save();
    return reclaimed;
  }
  leaseNext(token) {
    const workerId = this.state.tokens[tokenKey(token)]; if (!workerId) throw new Error('unauthorized worker');
    this.reclaimExpiredLeases();
    for (const entry of Object.values(this.state.tasks)) {
      if (entry.state !== 'pending') continue;
      let lease = structuredClone(entry.task);
      lease.leaseId = 'l-' + randomUUID(); lease.nonce = randomBytes(16).toString('base64url');
      lease.issuedAt = new Date(this.now()).toISOString(); lease.expiresAt = new Date(this.now() + 3600000).toISOString();
      lease.signature = 'REFERENCE-NOT-PRODUCTION-SIGNATURE';
      if (this.taskSigningKey) lease = signMobileTask(lease, this.taskSigningKey);
      const v = validateMobileTask(lease); if (!v.ok) throw new Error('lease invalid: ' + v.errors.join(','));
      entry.state = 'leased'; entry.lease = lease; entry.workerId = workerId; this.save(); return lease;
    }
    return null;
  }
  putResultObject(resultBytes, expectedSha, expectedBytes) {
    const data = Buffer.from(resultBytes);
    if (data.length !== expectedBytes || sha256(data) !== expectedSha) throw new Error('result object integrity mismatch');
    const target = join(this.objectsDir, expectedSha);
    if (!existsSync(target)) writeFileSync(target, data);
    return target;
  }
  submitResult(token, result, resultBytes) {
    const workerId = this.state.tokens[tokenKey(token)]; if (!workerId) throw new Error('unauthorized worker');
    const v = validateMobileResult(result); if (!v.ok) throw new Error('invalid result: ' + v.errors.join(','));
    const entry = this.state.tasks[result.taskId]; if (!entry || !entry.lease) throw new Error('unknown task/lease');
    if (entry.workerId !== workerId || result.workerId !== workerId) throw new Error('worker mismatch');
    if (result.leaseId !== entry.lease.leaseId || result.nonce !== entry.lease.nonce) throw new Error('lease/nonce mismatch');
    if (entry.state === 'submitted' || entry.state === 'accepted' || entry.state === 'rejected')
      return { duplicate: true, acceptedForValidation: false, reason: 'duplicate-replay' };
    if (entry.state !== 'leased') throw new Error('task is not leased');
    if (this.now() > Date.parse(entry.lease.expiresAt)) {
      entry.state = 'pending'; entry.attempts = (entry.attempts || 0) + 1;
      delete entry.lease; delete entry.workerId; this.save(); throw new Error('lease expired');
    }
    if (result.status === 'ok' && resultBytes !== undefined) this.putResultObject(resultBytes, result.resultSha256, result.resultBytes);
    entry.state = 'submitted'; entry.result = structuredClone(result); this.save();
    return { duplicate: false, acceptedForValidation: true };
  }
  reviewResult(taskId, decision, reason = '') {
    if (!['accepted', 'rejected'].includes(decision)) throw new Error('decision must be accepted or rejected');
    const entry = this.state.tasks[taskId]; if (!entry) throw new Error('unknown task');
    if (entry.state !== 'submitted') throw new Error('result is not awaiting review: ' + entry.state);
    entry.state = decision; entry.review = { decision, reason: String(reason), at: new Date(this.now()).toISOString() };
    this.save();
    return { taskId, decision, reason: entry.review.reason };
  }
}
