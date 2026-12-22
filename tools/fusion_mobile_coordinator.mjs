// In-memory REFERENCE coordinator for the draft Fusion Mobile protocol.
// Not a production server: no TLS/auth persistence/signature implementation.
import { randomBytes, randomUUID } from 'node:crypto';
import { validateMobileRegistration, validateMobileTask, validateMobileResult } from './fusion_mobile_protocol.mjs';

export class MemoryMobileCoordinator {
  constructor({ now = () => Date.now() } = {}) { this.now = now; this.workers = new Map(); this.tasks = new Map(); this.tokens = new Map(); }
  register(registration) {
    const v = validateMobileRegistration(registration); if (!v.ok) throw new Error('invalid registration: ' + v.errors.join(','));
    const workerId = 'w-' + randomUUID(); const token = randomBytes(24).toString('base64url');
    this.workers.set(workerId, { registration, token }); this.tokens.set(token, workerId);
    return { workerId, workerToken: token };
  }
  enqueue(task) {
    const v = validateMobileTask(task); if (!v.ok) throw new Error('invalid task: ' + v.errors.join(','));
    this.tasks.set(task.taskId, { task: structuredClone(task), state: 'pending' }); return task.taskId;
  }
  leaseNext(token) {
    const workerId = this.tokens.get(token); if (!workerId) throw new Error('unauthorized worker');
    for (const entry of this.tasks.values()) {
      if (entry.state !== 'pending') continue;
      const lease = structuredClone(entry.task);
      lease.leaseId = 'l-' + randomUUID(); lease.nonce = randomBytes(16).toString('base64url');
      lease.issuedAt = new Date(this.now()).toISOString(); lease.expiresAt = new Date(this.now() + 3600000).toISOString();
      lease.signature = 'REFERENCE-NOT-PRODUCTION-SIGNATURE';
      const v = validateMobileTask(lease); if (!v.ok) throw new Error('lease invalid: ' + v.errors.join(','));
      entry.state = 'leased'; entry.lease = lease; entry.workerId = workerId; return lease;
    }
    return null;
  }
  submitResult(token, result) {
    const workerId = this.tokens.get(token); if (!workerId) throw new Error('unauthorized worker');
    const v = validateMobileResult(result); if (!v.ok) throw new Error('invalid result: ' + v.errors.join(','));
    const entry = this.tasks.get(result.taskId); if (!entry || !entry.lease) throw new Error('unknown task/lease');
    if (entry.workerId !== workerId || result.workerId !== workerId) throw new Error('worker mismatch');
    if (result.leaseId !== entry.lease.leaseId || result.nonce !== entry.lease.nonce) throw new Error('lease/nonce mismatch');
    if (entry.state === 'submitted') return { duplicate: true, acceptedForValidation: false, reason: 'duplicate-replay' };
    if (entry.state !== 'leased') throw new Error('task is not leased');
    if (this.now() > Date.parse(entry.lease.expiresAt)) { entry.state = 'expired'; throw new Error('lease expired'); }
    entry.state = 'submitted'; entry.result = structuredClone(result);
    return { duplicate: false, acceptedForValidation: true };
  }
}
