// Fusion NNUE registry — immutable candidate artifacts, explicit champion pointer,
// validation decisions and rollback. All paths stored in registry.json are relative
// to the state directory so a training folder can be moved as a unit.
//
// CLI: node tools/fusion_registry.mjs status|init|rollback --state-dir <dir> [--base-net net89perm.bin]
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const REGISTRY_SCHEMA = 'fusion-nnue-registry-v1';
export const NNUE_BYTES = 30905920;

export function sha256File(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function atomicJson(path, obj) {
  const tmp = path + '.' + process.pid + '.tmp';
  writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n');
  renameSync(tmp, path);
}

function atomicCopy(src, dst) {
  const tmp = dst + '.' + process.pid + '.tmp';
  copyFileSync(src, tmp);
  renameSync(tmp, dst);
}

export function registryPath(stateDir) { return join(resolve(stateDir), 'registry.json'); }
export function activeNetPath(stateDir) { return join(resolve(stateDir), 'active.bin'); }

export function validateRegistry(reg) {
  if (!reg || reg.schema !== REGISTRY_SCHEMA) throw new Error('not a ' + REGISTRY_SCHEMA + ' registry');
  if (!reg.versions || !reg.championId || !reg.versions[reg.championId]) throw new Error('registry has no valid champion');
  if (reg.versions[reg.championId].status !== 'champion') throw new Error('champion pointer/status mismatch');
  return reg;
}

export function loadRegistry(stateDir) {
  const p = registryPath(stateDir);
  if (!existsSync(p)) throw new Error('registry not initialized: ' + p);
  return validateRegistry(JSON.parse(readFileSync(p, 'utf8')));
}

export function ensureRegistry(stateDir, baseNet = 'net89perm.bin') {
  const dir = resolve(stateDir);
  mkdirSync(join(dir, 'artifacts'), { recursive: true });
  mkdirSync(join(dir, 'validations'), { recursive: true });
  const p = registryPath(dir);
  if (existsSync(p)) {
    const reg = loadRegistry(dir);
    // Recover a missing active pointer from the immutable champion artifact;
    // never guess a different model.
    if (!existsSync(activeNetPath(dir))) {
      const art = join(dir, reg.versions[reg.championId].file);
      if (!existsSync(art)) throw new Error('champion artifact missing: ' + art);
      atomicCopy(art, activeNetPath(dir));
    }
    return reg;
  }
  if (!existsSync(baseNet)) throw new Error('base net missing: ' + baseNet);
  const size = statSync(baseNet).size;
  if (size !== NNUE_BYTES) throw new Error(`base net must be ${NNUE_BYTES} bytes, got ${size}`);
  const digest = sha256File(baseNet);
  const id = 'base-' + digest.slice(0, 12);
  const rel = `artifacts/${id}.bin`;
  atomicCopy(baseNet, join(dir, rel));
  if (sha256File(join(dir, rel)) !== digest) throw new Error('base artifact checksum mismatch');
  atomicCopy(join(dir, rel), activeNetPath(dir));
  const now = new Date().toISOString();
  const reg = {
    schema: REGISTRY_SCHEMA, createdAt: now, updatedAt: now, baseNet: basename(baseNet),
    championId: id, nextCandidate: 1,
    versions: {
      [id]: { id, kind: 'base', status: 'champion', createdAt: now, sha256: digest, bytes: size,
              file: rel, parentId: null, source: basename(baseNet), validation: null,
              previousChampion: null }
    },
    decisions: [{ at: now, action: 'init', versionId: id, sha256: digest }]
  };
  atomicJson(p, reg);
  return reg;
}

export function registerCandidate(stateDir, candidatePath, meta = {}) {
  const dir = resolve(stateDir);
  const reg = loadRegistry(dir);
  const size = statSync(candidatePath).size;
  if (size !== NNUE_BYTES) throw new Error(`candidate must be ${NNUE_BYTES} bytes, got ${size}`);
  const digest = sha256File(candidatePath);
  const seq = reg.nextCandidate || 1;
  const id = 'cand-' + String(seq).padStart(4, '0');
  reg.nextCandidate = seq + 1;
  const rel = `artifacts/${id}.bin`;
  atomicCopy(candidatePath, join(dir, rel));
  if (sha256File(join(dir, rel)) !== digest) throw new Error('candidate artifact checksum mismatch');
  const now = new Date().toISOString();
  reg.versions[id] = {
    id, kind: 'candidate', status: 'pending', createdAt: now, sha256: digest, bytes: size,
    file: rel, parentId: reg.championId, source: candidatePath ? basename(candidatePath) : null,
    training: meta || null, validation: null, previousChampion: null
  };
  reg.updatedAt = now;
  reg.decisions.push({ at: now, action: 'registered', versionId: id, sha256: digest, parentId: reg.championId });
  atomicJson(registryPath(dir), reg);
  return { registry: reg, version: reg.versions[id] };
}

function requireVersion(reg, id) {
  if (!reg.versions[id]) throw new Error('unknown version: ' + id);
  return reg.versions[id];
}

export function promoteCandidate(stateDir, id, validation, gate) {
  const dir = resolve(stateDir);
  const reg = loadRegistry(dir);
  const v = requireVersion(reg, id);
  if (v.status !== 'pending') throw new Error(`cannot promote ${id} from status ${v.status}`);
  const previous = reg.championId;
  const now = new Date().toISOString();
  if (previous) reg.versions[previous].status = 'retired';
  v.status = 'champion';
  v.previousChampion = previous;
  v.promotedAt = now;
  v.validation = validation || null;
  v.validationSummary = gate || null;
  reg.championId = id;
  reg.updatedAt = now;
  reg.decisions.push({ at: now, action: 'promoted', versionId: id, previousChampion: previous, sha256: v.sha256, gate: gate || null });
  // Artifact is already complete/immutable; publish it by atomic pointer copy.
  atomicCopy(join(dir, v.file), activeNetPath(dir));
  if (sha256File(activeNetPath(dir)) !== v.sha256) throw new Error('active net checksum mismatch after promotion');
  atomicJson(registryPath(dir), reg);
  return reg;
}

export function rejectCandidate(stateDir, id, validation, gate, reason = '') {
  const dir = resolve(stateDir);
  const reg = loadRegistry(dir);
  const v = requireVersion(reg, id);
  if (v.status !== 'pending') throw new Error(`cannot reject ${id} from status ${v.status}`);
  const now = new Date().toISOString();
  v.status = 'rejected';
  v.rejectedAt = now;
  v.validation = validation || null;
  v.validationSummary = gate || null;
  v.rejectionReason = reason || null;
  reg.updatedAt = now;
  reg.decisions.push({ at: now, action: 'rejected', versionId: id, sha256: v.sha256, gate: gate || null, reason: reason || null });
  atomicJson(registryPath(dir), reg);
  return reg;
}

export function rollbackRegistry(stateDir) {
  const dir = resolve(stateDir);
  const reg = loadRegistry(dir);
  const cur = reg.versions[reg.championId];
  const prevId = cur.previousChampion;
  if (!prevId || !reg.versions[prevId]) throw new Error('no previous champion to roll back to');
  const prev = reg.versions[prevId];
  if (!existsSync(join(dir, prev.file))) throw new Error('previous champion artifact missing: ' + prev.file);
  const now = new Date().toISOString();
  cur.status = 'rolled-back';
  prev.status = 'champion';
  reg.championId = prevId;
  reg.updatedAt = now;
  reg.decisions.push({ at: now, action: 'rollback', versionId: prevId, from: cur.id });
  atomicCopy(join(dir, prev.file), activeNetPath(dir));
  if (sha256File(activeNetPath(dir)) !== prev.sha256) throw new Error('active net checksum mismatch after rollback');
  atomicJson(registryPath(dir), reg);
  return reg;
}

export function registrySummary(reg) {
  return {
    schema: reg.schema, championId: reg.championId, updatedAt: reg.updatedAt,
    versions: Object.values(reg.versions).map(v => ({ id: v.id, kind: v.kind, status: v.status,
      sha256: v.sha256, createdAt: v.createdAt, previousChampion: v.previousChampion || null,
      accepted: v.validationSummary ? !!v.validationSummary.accepted : undefined }))
  };
}

function parse(argv) {
  const a = { cmd: argv[0], stateDir: null, baseNet: 'net89perm.bin' };
  for (let i = 1; i < argv.length; i += 2) {
    if (argv[i] === '--state-dir') a.stateDir = argv[i + 1];
    else if (argv[i] === '--base-net') a.baseNet = argv[i + 1];
    else throw new Error('unknown argument: ' + argv[i]);
  }
  if (!a.stateDir) throw new Error('usage: fusion_registry.mjs status|init|rollback --state-dir DIR [--base-net NET]');
  return a;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const a = parse(process.argv.slice(2));
    let out;
    if (a.cmd === 'status') out = registrySummary(loadRegistry(a.stateDir));
    else if (a.cmd === 'init') out = registrySummary(ensureRegistry(a.stateDir, a.baseNet));
    else if (a.cmd === 'rollback') out = registrySummary(rollbackRegistry(a.stateDir));
    else throw new Error('unknown command: ' + a.cmd);
    console.log(JSON.stringify(out, null, 2));
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
