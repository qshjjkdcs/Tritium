// The fake release lives in a new directory. Every fetch is intercepted before
// loading the CLI, including the anonymous download and post-upload readback.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ensureRegistry, NNUE_BYTES, promoteCandidate, registerCandidate, sha256File } from '../tools/fusion_registry.mjs';

const mock = `
import { readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const store = process.env.FAKE_RELEASE;
globalThis.fetch = async (url, opts = {}) => {
  const u = new URL(url);
  const assets = readdirSync(store).map(name => ({name, id: name, size: statSync(join(store,name)).size,
    browser_download_url: 'https://mock.invalid/' + name}));
  if (u.pathname.includes('/releases/tags/')) return Response.json({assets, upload_url:'https://mock.invalid/upload'});
  const name = u.searchParams.get('name') || u.pathname.split('/').pop();
  const path = join(store, name);
  if (opts.method === 'DELETE') { unlinkSync(path); return new Response(null,{status:204}); }
  if (opts.method === 'POST') {
    if (name.startsWith('manifest-') && process.env.FAIL_ONCE) {
      delete process.env.FAIL_ONCE;
      return new Response('failed',{status:422});
    }
    writeFileSync(path, opts.body, { flag: 'wx' });
    return Response.json({name, browser_download_url:'https://mock.invalid/'+name});
  }
  if (u.hostname !== 'mock.invalid') throw Error('unexpected URL');
  return new Response(readFileSync(path));
};`;

test('two registries, guarded publish, verified staging and corrupt downloads', t => {
  const root = mkdtempSync(join(tmpdir(), 'fusion-transfer-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const release = join(root, 'release');
  mkdirSync(release);
  const preload = join(root, 'mock.mjs');
  writeFileSync(preload, mock);
  const sync = fileURLToPath(new URL('../tools/fusion_sync.mjs', import.meta.url));
  const a = join(root, 'a', 'nnue'), b = join(root, 'b', 'nnue');
  function run(mode, dir, extra = {}, error) {
    const r = spawnSync(process.execPath, ['--import', pathToFileURL(preload).href,
      sync, mode, '--pipeline', 'tritium', '--state-dir', dir],
      { encoding: 'utf8', timeout: 30000, env: { ...process.env, FAKE_RELEASE: release, GH_TOKEN: 'fixture', ...extra } });
    if (error) { assert.equal(r.status, 1); assert.match(r.stderr, error); }
    else assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  }
  const base = join(root, 'base.bin'), candidate = join(root, 'next.bin');
  writeFileSync(base, Buffer.alloc(NNUE_BYTES));
  writeFileSync(candidate, Buffer.alloc(NNUE_BYTES, 1));
  const digest = sha256File(base), next = sha256File(candidate);
  const name = 'tritium-nnue-' + digest.slice(0, 16) + '.bin';
  const pointer = join(release, 'manifest-tritium.json');
  writeFileSync(join(release, name), readFileSync(base));
  writeFileSync(pointer, JSON.stringify({ schema: 'fusion-sync-manifest-v1', kind: 'nnue-champion',
    tag: 'fusion-sync', pipeline: 'tritium', asset: name, sha256: digest, size: NNUE_BYTES }));
  ensureRegistry(a, base);
  ensureRegistry(b, base);
  const v = registerCandidate(a, candidate).version;
  promoteCandidate(a, v.id, 'fixture', { accepted: true });
  run('push', a, { FAIL_ONCE: '1' }, /422/);
  assert.equal(JSON.parse(readFileSync(pointer)).sha256, digest);
  run('push', a);
  assert.match(run('push', a), /unchanged/);
  assert.match(run('push', b), /keeping remote/);
  assert.equal(JSON.parse(readFileSync(pointer)).sha256, next);
  run('pull', b);
  const receipt = join(root, 'b', 'sync', 'incoming', 'incoming-tritium.json');
  assert.equal(sha256File(JSON.parse(readFileSync(receipt)).file), next);
  assert.equal(sha256File(join(b, 'active.bin')), digest);
  const remote = JSON.parse(readFileSync(pointer));
  writeFileSync(join(release, remote.asset), readFileSync(base));
  run('pull', b, {}, /sha mismatch/);
  writeFileSync(pointer, JSON.stringify({ ...remote, pipeline: 'xenon' }));
  run('pull', b, {}, /invalid or incomplete/);
  assert.ok(existsSync(join(b, 'registry.json')));
});
