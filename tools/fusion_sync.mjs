// Fusion sync: per-pipeline manual/auto upload + download of trained artifacts.
// Remote: a dedicated prerelease tag (default `fusion-sync`) on the public repo.
// Namespaces: tritium (NNUE active net), deuterium (skill/mistake model), xenon (search policy).
// Auth for push: GH_TOKEN/GITHUB_TOKEN, else `gh auth token`, else git credential fill.
// Never prints or stores the token. Pull is anonymous (public repo).
// Usage:
//   node fusion_sync.mjs push  --state-dir fusion-runs/nnue [--pipeline tritium|deuterium|xenon|all]
//   node fusion_sync.mjs pull  --state-dir fusion-runs/nnue [--pipeline ...] [--incoming-dir ...]
//   node fusion_sync.mjs status [--state-dir ...]
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, join, resolve } from 'node:path';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; };
const repo = arg('repo', 'qshjjkdcs/Tritium');
const tag = arg('tag', 'fusion-sync');
const stateDir = resolve(arg('state-dir', 'fusion-runs/nnue'));
const incomingDir = resolve(arg('incoming-dir', join(stateDir, '..', 'sync', 'incoming')));
const mode = argv.find(a => !a.startsWith('--') && !['tritium', 'deuterium', 'xenon', 'all'].includes(a) && a !== argv[argv.indexOf('--state-dir') + 1]) || 'status';
const pipelinesArg = arg('pipeline', 'all');
const pipelines = pipelinesArg === 'all' ? ['tritium', 'deuterium', 'xenon'] : pipelinesArg.split(',').map(s => s.trim()).filter(Boolean);
if (!mode.match(/^(push|pull|status)$/)) { console.error('usage: fusion_sync.mjs push|pull|status'); process.exit(64); }
if (!pipelines.every(p => ['tritium', 'deuterium', 'xenon'].includes(p))) { console.error('unknown pipeline'); process.exit(64); }

const sha256 = b => createHash('sha256').update(b).digest('hex');
const API = 'https://api.github.com';
const UA = { 'User-Agent': 'tritium-fusion-sync', Accept: 'application/vnd.github+json' };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function getToken() {
  const envTok = (process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '').trim();
  if (envTok) return envTok;
  try { const r = spawnSync('gh', ['auth', 'token'], { encoding: 'utf8', timeout: 15000 }); if (r.status === 0 && r.stdout.trim()) return r.stdout.trim(); } catch {}
  try {
    const r = spawnSync('git', ['credential', 'fill'], { input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8', timeout: 15000 });
    if (r.status === 0) { const m = /^password=(.+)$/m.exec(r.stdout || ''); if (m && m[1].trim()) return m[1].trim(); }
  } catch {}
  return null;
}

async function gh(method, url, token, body, raw = false) {
  const headers = { ...UA };
  if (token) headers.Authorization = 'Bearer ' + token;
  let res;
  const reqHeaders = body ? { ...headers, 'Content-Type': raw ? 'application/octet-stream' : 'application/json' } : headers;
  for (let i = 0; i < 4; i++) {
    res = await fetch(url, { method, headers: reqHeaders, body: body ? (raw ? body : JSON.stringify(body)) : undefined });
    if (res.status !== 403 && res.status !== 429 && res.status < 500) break;
    await sleep(1500 * (i + 1));
  }
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`${method} ${url.replace(/https:\/\/[^/]+/, '')} -> ${res.status} ${t.slice(0, 240)}`);
  }
  const ct = res.headers.get('content-type') || '';
  return ct.includes('application/json') ? res.json() : res.arrayBuffer();
}

// Local artifact for each pipeline, with its manifest fields.
function localArtifact(p) {
  if (p === 'tritium') {
    const f = join(stateDir, 'active.bin');
    if (!existsSync(f)) return null;
    let championId = null;
    try { championId = JSON.parse(readFileSync(join(stateDir, 'registry.json'), 'utf8')).championId; } catch {}
    return { pipeline: p, kind: 'nnue-champion', file: f, ext: 'bin', extra: { championId, remoteName: 'tritium-nnue' } };
  }
  if (p === 'deuterium') {
    const f = join(stateDir, 'deuterium-model.json');
    if (!existsSync(f)) return null;
    return { pipeline: p, kind: 'deuterium-skill-mistake-model', file: f, ext: 'json', extra: { remoteName: 'deuterium' } };
  }
  const f = join(stateDir, 'xenon-policy.json');
  if (!existsSync(f)) return null;
  return { pipeline: p, kind: 'xenon-search-policy', file: f, ext: 'json', extra: { remoteName: 'xenon' } };
}

async function findRelease(token, create) {
  let r;
  try { r = await gh('GET', `${API}/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`, token); }
  catch (e) { if (!create || !String(e.message).includes('-> 404')) throw e; r = null; }
  if (r) return r;
  return gh('POST', `${API}/repos/${repo}/releases`, token, {
    tag_name: tag, name: 'Fusion sync (auto)', prerelease: true, draft: false,
    body: 'Fusion automatic sync store. Per-pipeline namespaces: tritium (NNUE), deuterium (skill/mistake model), xenon (search policy).' });
}

async function uploadAsset(rel, token, name, buffer) {
  const existing = (rel.assets || []).find(a => a.name === name);
  if (existing) await gh('DELETE', `${API}/repos/${repo}/releases/assets/${existing.id}`, token);
  const url = rel.upload_url.replace(/\{.*\}/, '') + '?name=' + encodeURIComponent(name);
  return gh('POST', url, token, buffer, true);
}

async function push(p, token) {
  if (!token) throw new Error('no GitHub token for push (set GH_TOKEN/GITHUB_TOKEN, gh auth login, or git credential)');
  const a = localArtifact(p); if (!a) { console.log(`push ${p}: local artifact missing, skip`); return null; }
  const buf = readFileSync(a.file); const sha = sha256(buf);
  const name = `${a.extra.remoteName}-${sha.slice(0, 16)}.${a.ext}`;
  const rel = await findRelease(token, true);
  const manifestName = `manifest-${p}.json`;
  const manifest = {
    schema: 'fusion-sync-manifest-v1', pipeline: p, kind: a.kind, tag, asset: name,
    sha256: sha, size: buf.length, createdAt: new Date().toISOString(), ...a.extra,
  };
  // Skip if remote manifest already points at the same hash.
  const oldAsset = (rel.assets || []).find(x => x.name === manifestName);
  if (oldAsset) {
    try {
      const old = JSON.parse(Buffer.from(await gh('GET', `${API}/repos/${repo}/releases/assets/${oldAsset.id}`, token, undefined, true)).toString('utf8'));
      if (old.sha256 === sha) { console.log(`push ${p}: unchanged ${sha.slice(0, 12)}`); return old; }
    } catch {}
  }
  await uploadAsset(rel, token, name, buf);
  await uploadAsset(rel, token, manifestName, Buffer.from(JSON.stringify(manifest, null, 2) + '\n'));
  const localSync = join(stateDir, '..', 'sync'); mkdirSync(localSync, { recursive: true });
  writeFileSync(join(localSync, `last-push-${p}.json`), JSON.stringify({ ...manifest, uploadedAt: new Date().toISOString() }, null, 2));
  console.log(`push ${p}: uploaded ${name} (${buf.length} bytes, sha ${sha.slice(0, 12)})`);
  return manifest;
}

async function pull(p, token) {
  const rel = await findRelease(token || getToken(), false);
  const manifestName = `manifest-${p}.json`;
  const asset = (rel.assets || []).find(x => x.name === manifestName);
  if (!asset) { console.log(`pull ${p}: no remote manifest`); return null; }
  const man = JSON.parse(Buffer.from(await fetch(asset.browser_download_url + '?ts=' + Date.now(), { headers: UA }).then(r => r.arrayBuffer())).toString('utf8'));
  const local = localArtifact(p);
  const localSha = local ? sha256(readFileSync(local.file)) : null;
  if (localSha === man.sha256) { console.log(`pull ${p}: up to date (${man.sha256.slice(0, 12)})`); return { ...man, changed: false }; }
  const buf = Buffer.from(await fetch(asset.browser_download_url.replace(manifestName, man.asset), { headers: UA }).then(r => r.arrayBuffer()));
  const got = sha256(buf);
  if (got !== man.sha256) throw new Error(`pull ${p}: sha mismatch for ${man.asset}`);
  mkdirSync(incomingDir, { recursive: true });
  const dest = join(incomingDir, `${p}-${man.sha256.slice(0, 16)}.${p === 'tritium' ? 'bin' : 'json'}`);
  writeFileSync(dest, buf);
  const record = { ...man, receivedAt: new Date().toISOString(), file: dest, localSha, changed: true };
  writeFileSync(join(incomingDir, `incoming-${p}.json`), JSON.stringify(record, null, 2) + '\n');
  console.log(`pull ${p}: downloaded ${man.asset} -> ${dest} (sha verified ${got.slice(0, 12)})`);
  return record;
}

async function status() {
  const token = getToken();
  const rel = token ? await findRelease(token, false).catch(() => null) : await findRelease(null, false).catch(() => null);
  for (const p of ['tritium', 'deuterium', 'xenon']) {
    const a = localArtifact(p); const lsha = a ? sha256(readFileSync(a.file)) : null;
    let rsha = null;
    if (rel) { try { const m = (rel.assets || []).find(x => x.name === `manifest-${p}.json`); if (m) rsha = JSON.parse(Buffer.from(await fetch(m.browser_download_url + '?ts=' + Date.now(), { headers: UA }).then(r => r.arrayBuffer())).toString('utf8')).sha256; } catch {} }
    console.log(`${p}: local ${lsha ? lsha.slice(0, 12) : 'none'} remote ${rsha ? rsha.slice(0, 12) : 'none'} ${lsha && rsha && lsha === rsha ? 'in-sync' : 'differs/missing'}`);
  }
}

(async () => {
  const token = getToken();
  for (const p of pipelines) {
    if (mode === 'push') await push(p, token);
    else if (mode === 'pull') await pull(p, token);
  }
  if (mode === 'status') await status();
})().catch(e => { console.error('fusion_sync: ' + (e && e.message || e)); process.exit(1); });
