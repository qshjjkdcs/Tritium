// M22 — versioned cloud distribution of validated weakness research.
// A package is an immutable, content-hashed set of weakness records.
import { createHash } from 'node:crypto';

export function packageHash(p) {
  return createHash('sha256')
    .update(JSON.stringify({ version: p.version, weaknesses: p.weaknesses }))
    .digest('hex');
}

export function createPackage({ version, weaknesses }) {
  if (!version || !Array.isArray(weaknesses)) throw new Error('version and weaknesses required');
  const p = { version, created: new Date().toISOString(), weaknesses };
  p.hash = packageHash(p);
  return p;
}

export function verifyPackage(p) {
  return !!p && typeof p.hash === 'string' && p.hash === packageHash(p);
}

// Incremental sync: what changed between two versions (by weakness id).
export function incrementalUpdate(prev, next) {
  const ids = l => new Set((l.weaknesses || []).map(w => w.id));
  const a = ids(prev), b = ids(next);
  return {
    added: [...b].filter(id => !a.has(id)),
    removed: [...a].filter(id => !b.has(id)),
    unchanged: [...b].filter(id => a.has(id)),
  };
}
