// Fusion NNUE registry and promotion/rollback invariants (no engine required).
import test from 'node:test';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, statSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  NNUE_BYTES, ensureRegistry, loadRegistry, registerCandidate, promoteCandidate,
  rejectCandidate, rollbackRegistry, sha256File, activeNetPath, registrySummary
} from '../tools/fusion_registry.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-reg-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const base = join(dir, 'base.bin');
  writeFileSync(base, Buffer.alloc(NNUE_BYTES, 0x11));
  const state = join(dir, 'state');
  return { dir, base, state };
}
function bytes(t, dir, name, fill) {
  const p = join(dir, name);
  writeFileSync(p, Buffer.alloc(NNUE_BYTES, fill));
  return p;
}

test('registry starts from immutable embed-equivalent base and recovers active pointer', (t) => {
  const { base, state, dir } = fixture(t);
  const reg = ensureRegistry(state, base);
  assert.equal(reg.schema, 'fusion-nnue-registry-v1');
  assert.equal(reg.championId, 'base-' + sha256File(base).slice(0, 12));
  assert.equal(reg.versions[reg.championId].status, 'champion');
  assert.equal(sha256File(activeNetPath(state)), sha256File(base));
  assert.equal(statSync(join(state, reg.versions[reg.championId].file)).size, NNUE_BYTES);
  rmSync(activeNetPath(state));
  const recovered = ensureRegistry(state, join(dir, 'does-not-exist.bin'));
  assert.equal(recovered.championId, reg.championId);
  assert.equal(sha256File(activeNetPath(state)), sha256File(base));
});

test('candidate rejection never changes the champion or active weights', (t) => {
  const { base, state, dir } = fixture(t);
  ensureRegistry(state, base);
  const before = sha256File(activeNetPath(state));
  const cand = bytes(t, dir, 'bad.bin', 0x22);
  const { version } = registerCandidate(state, cand, { note: 'test' });
  assert.equal(version.status, 'pending');
  assert.equal(version.kind, 'candidate');
  assert.equal(version.sha256, sha256File(cand));
  assert.equal(sha256File(activeNetPath(state)), before);
  rejectCandidate(state, version.id, 'validations/x.json', { accepted: false, score: 0.5 }, 'lower-bound');
  const reg = loadRegistry(state);
  assert.equal(reg.versions[version.id].status, 'rejected');
  assert.equal(reg.championId, reg.versions[reg.championId].id);
  assert.equal(reg.versions[reg.championId].kind, 'base');
  assert.equal(sha256File(activeNetPath(state)), before);
  assert.equal(reg.decisions.at(-1).action, 'rejected');
});

test('promotion switches the active net atomically and rollback restores the prior champion', (t) => {
  const { base, state, dir } = fixture(t);
  ensureRegistry(state, base);
  const baseId = loadRegistry(state).championId;
  const cand = bytes(t, dir, 'good.bin', 0x33);
  const { version } = registerCandidate(state, cand, { training: { epoch: 2 } });
  promoteCandidate(state, version.id, 'validations/v.json', { accepted: true, score: 0.7 });
  let reg = loadRegistry(state);
  assert.equal(reg.championId, version.id);
  assert.equal(reg.versions[version.id].status, 'champion');
  assert.equal(reg.versions[version.id].previousChampion, baseId);
  assert.equal(reg.versions[baseId].status, 'retired');
  assert.equal(sha256File(activeNetPath(state)), sha256File(cand));
  assert.throws(() => promoteCandidate(state, version.id, null, null), /status champion/);

  // A second promotion builds a chain; one rollback returns to version, two to base.
  const cand2 = bytes(t, dir, 'good2.bin', 0x44);
  const second = registerCandidate(state, cand2).version;
  promoteCandidate(state, second.id, null, { accepted: true });
  assert.equal(loadRegistry(state).championId, second.id);
  reg = rollbackRegistry(state);
  assert.equal(reg.championId, version.id);
  assert.equal(reg.versions[version.id].status, 'champion');
  assert.equal(reg.versions[second.id].status, 'rolled-back');
  assert.equal(sha256File(activeNetPath(state)), sha256File(cand));
  reg = rollbackRegistry(state);
  assert.equal(reg.championId, baseId);
  assert.equal(reg.versions[baseId].status, 'champion');
  assert.equal(sha256File(activeNetPath(state)), sha256File(base));
  assert.throws(() => rollbackRegistry(state), /no previous champion/);
  assert.equal(reg.decisions.filter(d => d.action === 'rollback').length, 2);
});

test('malformed candidates and invalid state transitions are refused', (t) => {
  const { base, state, dir } = fixture(t);
  ensureRegistry(state, base);
  const short = join(dir, 'short.bin'); writeFileSync(short, Buffer.alloc(10));
  assert.throws(() => registerCandidate(state, short), /must be 30905920 bytes/);
  const reg = loadRegistry(state);
  assert.throws(() => promoteCandidate(state, 'missing', null, null), /unknown version/);
  assert.throws(() => rollbackRegistry(state), /no previous champion/);
  // Corrupt registry JSON must not be treated as a valid registry.
  const badDir = join(dir, 'bad'); mkdirSync(badDir); writeFileSync(join(badDir, 'registry.json'), '{"schema":"nope"}');
  assert.throws(() => loadRegistry(badDir), /not a fusion-nnue-registry-v1/);
});

test('changed artifacts cannot publish as champion or replace committed weights', t => {
  const { base, state, dir } = fixture(t);
  const initialized = ensureRegistry(state, base);
  const candidate = bytes(t, dir, 'candidate.bin', 0x22);
  const { version } = registerCandidate(state, candidate);
  const candidateArtifact = join(state, version.file);
  const registry = join(state, 'registry.json');
  const active = activeNetPath(state);

  let prior = readFileSync(registry, 'utf8');
  writeFileSync(candidateArtifact, Buffer.alloc(NNUE_BYTES, 0x33));
  assert.throws(() => promoteCandidate(state, version.id, null, { accepted: true }), /checksum mismatch/);
  assert.equal(readFileSync(registry, 'utf8'), prior);
  assert.equal(sha256File(active), initialized.versions[initialized.championId].sha256);

  writeFileSync(candidateArtifact, readFileSync(candidate));
  const unserializable = { accepted: true };
  unserializable.self = unserializable;
  assert.throws(() => promoteCandidate(state, version.id, null, unserializable), /circular structure/);
  assert.equal(readFileSync(registry, 'utf8'), prior);
  assert.equal(sha256File(active), initialized.versions[initialized.championId].sha256);

  const promoted = promoteCandidate(state, version.id, null, { accepted: true });
  prior = readFileSync(registry, 'utf8');
  writeFileSync(join(state, initialized.versions[initialized.championId].file), Buffer.alloc(NNUE_BYTES, 0x44));
  assert.throws(() => rollbackRegistry(state), /checksum mismatch/);
  assert.equal(readFileSync(registry, 'utf8'), prior);
  assert.equal(sha256File(active), promoted.versions[version.id].sha256);
});

test('registry recovers a mismatched active file only from a verified champion', t => {
  const { base, state } = fixture(t);
  const reg = ensureRegistry(state, base);
  const champion = reg.versions[reg.championId];
  const active = activeNetPath(state);
  writeFileSync(active, 'interrupted publication');
  ensureRegistry(state);
  assert.equal(sha256File(active), champion.sha256);

  writeFileSync(active, 'interrupted publication');
  writeFileSync(join(state, champion.file), 'damaged champion');
  assert.throws(() => ensureRegistry(state), /checksum mismatch/);
  assert.equal(readFileSync(active, 'utf8'), 'interrupted publication');
});

test('registry writers and recovery respect a competing writer lock', t => {
  const { base, state, dir } = fixture(t);
  const reg = ensureRegistry(state, base);
  const candidate = bytes(t, dir, 'candidate.bin', 0x22);
  const { version } = registerCandidate(state, candidate);
  const lock = join(state, '.registry-write-lock');
  mkdirSync(lock);

  const mutations = [
    () => ensureRegistry(state),
    () => registerCandidate(state, candidate),
    () => promoteCandidate(state, version.id),
    () => rejectCandidate(state, version.id),
    () => rollbackRegistry(state),
  ];
  for (const mutate of mutations) assert.throws(mutate, /registry is busy/);
  assert.equal(loadRegistry(state).championId, reg.championId);
  assert.equal(loadRegistry(state).versions[version.id].status, 'pending');
  assert.equal(sha256File(activeNetPath(state)), reg.versions[reg.championId].sha256);
  assert.equal(existsSync(lock), true);
});

test('metadata commit failure restores the previously active champion', t => {
  const { base, state, dir } = fixture(t);
  const reg = ensureRegistry(state, base);
  const { version } = registerCandidate(state, bytes(t, dir, 'candidate.bin', 0x22));
  const registry = join(state, 'registry.json');
  const prior = readFileSync(registry, 'utf8');
  const rename = fs.renameSync;
  const failure = t.mock.method(fs, 'renameSync', (src, dst) => {
    if (dst === registry) throw new Error('simulated registry commit failure');
    return rename(src, dst);
  });
  syncBuiltinESMExports();
  try {
    assert.throws(() => promoteCandidate(state, version.id, null, { accepted: true }), /simulated registry commit failure/);
  } finally {
    failure.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(readFileSync(registry, 'utf8'), prior);
  assert.equal(sha256File(activeNetPath(state)), reg.versions[reg.championId].sha256);
  assert.deepEqual(fs.readdirSync(state).sort(), ['active.bin', 'artifacts', 'registry.json', 'validations']);
});

test('a result cannot promote over a different champion or digest', t => {
  const { base, state, dir } = fixture(t);
  const initial = ensureRegistry(state, base);
  const parent = initial.versions[initial.championId];
  const first = registerCandidate(state, bytes(t, dir, 'first.bin', 0x22)).version;
  const second = registerCandidate(state, bytes(t, dir, 'second.bin', 0x33)).version;
  assert.throws(() => promoteCandidate(state, first.id, null, { accepted: true },
    { id: parent.id, sha256: first.sha256 }), /validated champion changed/);
  assert.equal(sha256File(activeNetPath(state)), parent.sha256);
  promoteCandidate(state, first.id, null, { accepted: true }, parent);
  assert.throws(() => promoteCandidate(state, second.id, null, { accepted: true }, parent), /validated champion changed/);
  assert.throws(() => promoteCandidate(state, second.id, null, { accepted: true }), /validated champion changed/);
  const final = loadRegistry(state);
  assert.equal(final.championId, first.id);
  assert.equal(final.versions[second.id].status, 'pending');
  assert.equal(sha256File(activeNetPath(state)), first.sha256);
});
