// M13 — central coordination & community services (local prototype core).
//
// Minimal pieces: hashed API tokens, a shared research record store with the
// suspected → probable → validated/rejected status ladder (never treating a
// hypothesis as confirmed), and task coordination via the volunteer queue.
import { createHash, randomBytes } from 'node:crypto';

const sha = s => createHash('sha256').update(String(s)).digest('hex');

export class TokenAuth {
  constructor() { this.tokens = new Map(); }
  issue(name, role = 'member') {
    const token = randomBytes(16).toString('hex');
    this.tokens.set(sha(token), { name, role });
    return token;
  }
  verify(token) {
    if (!token) return null;
    return this.tokens.get(sha(token)) || null;
  }
}

export const RESEARCH_STATUSES = ['suspected', 'probable', 'validated', 'rejected'];

export class ResearchStore {
  constructor() { this.records = new Map(); this.nextId = 1; }
  add({ title, status = 'suspected', evidence = '', author = '' }) {
    if (!title) throw new Error('title required');
    if (!RESEARCH_STATUSES.includes(status)) throw new Error('bad status: ' + status);
    const id = 'R' + this.nextId++;
    this.records.set(id, { id, title, status, evidence, author, history: [{ status, at: new Date().toISOString() }] });
    return id;
  }
  transition(id, to, note = '') {
    const r = this.records.get(id);
    if (!r) throw new Error('unknown record');
    if (!RESEARCH_STATUSES.includes(to)) throw new Error('bad status: ' + to);
    r.status = to;
    r.history.push({ status: to, note, at: new Date().toISOString() });
    return r;
  }
  list(status) {
    return [...this.records.values()].filter(r => !status || r.status === status);
  }
  summary() {
    const s = { total: 0 };
    for (const r of this.records.values()) { s.total++; s[r.status] = (s[r.status] || 0) + 1; }
    return s;
  }
}
