// Version registry for the self-training pipeline: candidates, champion pointer,
// promote / reject / rollback. Artifacts are referenced by name + sha256.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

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

function cli() {
  const [file, cmd, ...rest] = process.argv.slice(2);
  if (!file || !cmd) throw new Error('usage: version_registry.mjs <state.json> register|promote|reject|rollback|status [id]');
  const reg = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : createRegistry();
  let out;
  if (cmd === 'register') out = register(reg, { kind: rest[0] || 'engine', note: rest[1] || '' });
  else if (cmd === 'promote') out = promote(reg, rest[0]);
  else if (cmd === 'reject') out = reject(reg, rest[0]);
  else if (cmd === 'rollback') out = rollback(reg);
  else if (cmd === 'status') out = reg;
  else throw new Error('unknown command: ' + cmd);
  writeFileSync(file, JSON.stringify(reg, null, 1));
  console.log(typeof out === 'string' ? out : JSON.stringify(out));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  try { cli(); } catch (e) { console.error(e.message); process.exitCode = 1; }
