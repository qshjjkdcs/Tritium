// Fusion NNUE registry and promotion/rollback invariants (no engine required).
import test from 'node:test';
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
