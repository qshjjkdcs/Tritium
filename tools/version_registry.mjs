// Version registry for the self-training pipeline: candidates, champion pointer,
// promote / reject / rollback. Artifacts are referenced by name + sha256.
import { createHash } from 'node:crypto';

export function createRegistry() {
  return { schema: 1, nextId: 1, champion: null, versions: {} };
}

export function artifactDigest(artifacts = []) {
  const h = createHash('sha256');
  for (const a of [...artifacts].sort((x, y) => String(x.name).localeCompare(String(y.name))))
    h.update(String(a.name) + ':' + String(a.sha256) + '\n');
  return h.digest('hex');
}

export function register(registry, { kind = 'engine', artifacts = [], parent = null, note = '' } = {}) {
  if (parent != null && !registry.versions[parent]) throw new Error('unknown parent: ' + parent);
  const id = 'v' + String(registry.nextId).padStart(4, '0');
  registry.nextId++;
  registry.versions[id] = {
    id, kind, artifacts, parent, note,
    status: 'candidate', createdAt: new Date().toISOString(),
    previousChampion: null, artifactDigest: artifactDigest(artifacts)
  };
  return id;
}

export function promote(registry, id) {
  const v = registry.versions[id];
  if (!v) throw new Error('unknown version: ' + id);
  if (v.status === 'rejected') throw new Error('cannot promote a rejected version');
  const prev = registry.champion;
  if (prev === id) return id;
  if (prev) registry.versions[prev].status = 'retired';
  v.previousChampion = prev;
  v.status = 'champion';
  registry.champion = id;
  return id;
}

export function reject(registry, id) {
  const v = registry.versions[id];
  if (!v) throw new Error('unknown version: ' + id);
  if (v.status === 'champion') throw new Error('cannot reject the champion; rollback first');
  v.status = 'rejected';
  return id;
}

export function rollback(registry) {
  const cur = registry.champion && registry.versions[registry.champion];
  if (!cur || !cur.previousChampion) throw new Error('no previous champion to roll back to');
  cur.status = 'rolled-back';
  const prev = registry.versions[cur.previousChampion];
  prev.status = 'champion';
  registry.champion = prev.id;
  return prev.id;
}

export function history(registry) {
  return Object.keys(registry.versions);
}
