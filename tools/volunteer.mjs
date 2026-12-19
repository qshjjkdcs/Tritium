#!/usr/bin/env node
// Tritium volunteer distributed research — coordinator core (M11 v1).
//
// In-memory prototype of the Fishtest-inspired pull model:
//  - submit a task (kind whitelist, payload, replicas, requires capabilities)
//  - a worker leases one task (expiring lease = now + leaseMs)
//  - heartbeat extends the lease; expiry re-queues the task for another worker
//  - submitResult is idempotent per worker; results need `replicas` distinct
//    agreeing workers to become accepted; any disagreement marks it disputed
//
// No network, signing or sandboxing yet (documented limits in
// VOLUNTEER_RESEARCH.md).
export class VolunteerCoordinator {
  constructor({ leaseMs = 30000 } = {}) {
    this.leaseMs = leaseMs;
    this.tasks = new Map();
    this.nextId = 1;
  }

  submit({ kind, payload = {}, replicas = 2, requires = [] }) {
    if (!kind) throw new Error('kind required');
    if (!Number.isInteger(replicas) || replicas < 1) throw new Error('bad replicas');
    const id = 'T' + this.nextId++;
    this.tasks.set(id, { id, kind, payload, replicas, requires,
                         status: 'queued', lease: null, results: {}, accepted: null });
    return id;
  }

  expire(now = Date.now()) {
    for (const t of this.tasks.values()) {
      if (t.status === 'leased' && t.lease && t.lease.expires <= now) {
        t.status = 'queued';
        t.lease = null;
      }
    }
  }

  lease(workerId, caps = [], now = Date.now()) {
    this.expire(now);
    for (const t of this.tasks.values()) {
      if (t.status !== 'queued') continue;
      if (workerId in t.results) continue;
      if (t.requires.some(c => !caps.includes(c))) continue;
      t.status = 'leased';
      t.lease = { workerId, expires: now + this.leaseMs };
      return { id: t.id, kind: t.kind, payload: t.payload };
    }
    return null;
  }

  heartbeat(workerId, id, now = Date.now()) {
    const t = this.tasks.get(id);
    if (!t || t.status !== 'leased' || t.lease.workerId !== workerId) return false;
    t.lease.expires = now + this.leaseMs;
    return true;
  }

  submitResult(workerId, id, result, now = Date.now()) {
    const t = this.tasks.get(id);
    if (!t) throw new Error('unknown task');
    const key = JSON.stringify(result);
    if (workerId in t.results) {
      if (JSON.stringify(t.results[workerId]) === key)
        return { accepted: t.status === 'done', reason: 'idempotent' };
      return { accepted: false, reason: 'conflicting result' };
    }
    if (!t.lease || t.lease.workerId !== workerId)
      return { accepted: false, reason: 'no lease' };
    if (t.lease.expires <= now) {
      this.expire(now); // requeue for another worker
      return { accepted: false, reason: 'lease expired' };
    }

    t.results[workerId] = result;
    t.lease = null;
    const values = Object.values(t.results).map(v => JSON.stringify(v));
    if (new Set(values).size > 1) {
      t.status = 'disputed';
      return { accepted: false, reason: 'disputed' };
    }
    if (values.length >= t.replicas) {
      t.status = 'done';
      t.accepted = result;
      return { accepted: true };
    }
    t.status = 'queued'; // need another (different) worker for redundancy
    return { accepted: false, reason: 'pending' };
  }

  summary() {
    const s = { total: this.tasks.size, queued: 0, leased: 0, done: 0, disputed: 0 };
    for (const t of this.tasks.values()) s[t.status]++;
    return s;
  }
}

if (process.argv[1] && process.argv[1].endsWith('volunteer.mjs')) {
  console.log('Tritium volunteer coordinator (M11 core library).');
  console.log('Use VolunteerCoordinator from tools/volunteer.mjs; see VOLUNTEER_RESEARCH.md.');
}
