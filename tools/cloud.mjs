// Tritium cloud-first central infrastructure — local, provider-agnostic
// prototype (M12 v1). Every piece is file-backed and works offline; a real
// cloud backend can replace the storage paths later without changing APIs.
//
//  - ObjectStore: content-addressed JSON blob store (sha256 keys)
//  - SpendCap:   hard USD budget ledger (charge is refused beyond the cap)
//  - OfflineQueue: persisted job queue with leases (offline-run capable)
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { VolunteerCoordinator } from './volunteer.mjs';

export class ObjectStore {
  constructor(dir) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
  }
  put(value) {
    const text = JSON.stringify(value);
    const key = createHash('sha256').update(text).digest('hex');
    const file = path.join(this.dir, key + '.json');
    if (!existsSync(file)) writeFileSync(file, text);
    return key;
  }
  get(key) {
    const file = path.join(this.dir, String(key).replace(/[^0-9a-f]/gi, '') + '.json');
    if (!existsSync(file)) return null;
    return JSON.parse(readFileSync(file, 'utf8'));
  }
  list() {
    return readdirSync(this.dir).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5));
  }
}

export class SpendCap {
  constructor({ capUsd, ledgerPath }) {
    this.capUsd = Number(capUsd) || 0;
    this.ledgerPath = ledgerPath;
    this.entries = existsSync(ledgerPath) ? JSON.parse(readFileSync(ledgerPath, 'utf8')) : [];
  }
  spent() { return this.entries.reduce((a, e) => a + e.amountUsd, 0); }
  remaining() { return Math.max(0, this.capUsd - this.spent()); }
  charge(amountUsd, note = '') {
    const amount = Number(amountUsd);
    if (!Number.isFinite(amount) || amount < 0) return { allowed: false, reason: 'invalid amount' };
    // Re-read the ledger so two local writers cannot both authorise against a
    // stale balance (audit #49: 14 authorised against a cap of 10).
    if (existsSync(this.ledgerPath)) this.entries = JSON.parse(readFileSync(this.ledgerPath, 'utf8'));
    if (this.spent() + amount > this.capUsd) return { allowed: false, reason: 'cap exceeded' };
    this.entries.push({ at: new Date().toISOString(), amountUsd: amount, note });
    writeFileSync(this.ledgerPath, JSON.stringify(this.entries, null, 2));
    return { allowed: true, remaining: this.remaining() };
  }
}

// A persisted wrapper around the volunteer coordinator: the queue survives
// restarts (state saved after every mutation) and can be drained offline.
export class OfflineQueue {
  constructor(statePath, { leaseMs = 30000 } = {}) {
    this.statePath = statePath;
    this.coordinator = new VolunteerCoordinator({ leaseMs });
    if (existsSync(statePath)) this._load();
  }
  _save() {
    const tasks = [...this.coordinator.tasks.values()].map(t => ({ ...t }));
    writeFileSync(this.statePath, JSON.stringify({ nextId: this.coordinator.nextId, tasks }, null, 2));
  }
  _load() {
    const data = JSON.parse(readFileSync(this.statePath, 'utf8'));
    this.coordinator.nextId = data.nextId || 1;
    for (const t of data.tasks || []) this.coordinator.tasks.set(t.id, t);
  }
  submit(task) { const id = this.coordinator.submit(task); this._save(); return id; }
  lease(workerId, caps, now) { const r = this.coordinator.lease(workerId, caps, now); this._save(); return r; }
  submitResult(workerId, id, result, now) {
    const r = this.coordinator.submitResult(workerId, id, result, now);
    this._save();
    return r;
  }
  summary() { return this.coordinator.summary(); }
}
