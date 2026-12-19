// M14 — autonomous global software improvement: release manifests, HMAC
// signing/verification and a staged rollout state machine with rollback.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export function manifest(version, commit, artifacts) {
  return {
    version, commit,
    artifacts: artifacts.map(a => ({ name: a.name, sha256: a.sha256 })),
    created: new Date().toISOString(),
  };
}

const body = m => JSON.stringify({ version: m.version, commit: m.commit, artifacts: m.artifacts });

export function signManifest(m, secret) {
  return { ...m, signature: createHmac('sha256', secret).update(body(m)).digest('hex') };
}

export function verifyManifest(m, secret) {
  if (!m || typeof m.signature !== 'string') return false;
  const expected = createHmac('sha256', secret).update(body(m)).digest('hex');
  const a = Buffer.from(m.signature, 'hex');
  const b = Buffer.from(expected, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

// Rollout stages: staging -> canary -> stable; rollback from any active stage.
export class Rollout {
  constructor(version) { this.version = version; this.state = 'staging'; this.log = []; }
  _set(s, note) { this.state = s; this.log.push({ state: s, note, at: new Date().toISOString() }); }
  promote() {
    if (this.state === 'staging') { this._set('canary', 'promoted'); return this.state; }
    if (this.state === 'canary') { this._set('stable', 'promoted'); return this.state; }
    throw new Error('cannot promote from ' + this.state);
  }
  rollback() { this._set('rolled-back', 'rollback'); return this.state; }
}

// M23 — clean install / upgrade / rollback lifecycle ledger.
export class LifecycleLedger {
  constructor() { this.current = null; this.log = []; }
  install(version) {
    if (this.current) throw new Error('already installed');
    this.current = version;
    this.log.push({ action: 'install', version });
    return version;
  }
  upgrade(version) {
    if (!this.current) throw new Error('not installed');
    if (version === this.current) throw new Error('same version');
    this.log.push({ action: 'upgrade', from: this.current, to: version });
    this.current = version;
    return version;
  }
  rollback() {
    for (let i = this.log.length - 1; i >= 0; i--) {
      const e = this.log[i];
      if (e.action === 'upgrade' && e.to === this.current) {
        this.current = e.from;
        this.log.push({ action: 'rollback', to: e.from });
        return this.current;
      }
    }
    throw new Error('no upgrade to roll back');
  }
}
