// Read the validated shared Tritium champion from the public fusion-sync release
// and adopt it as the repository's default net89perm.bin.
// Safe by construction: validates manifest schema, namespace, SHA-256, asset name
// and NNUE size before replacing anything. Does not upload user data.
// Usage: node tools/fusion_adopt_champion.mjs [--write] [--net net89perm.bin]
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { NNUE_BYTES } from './fusion_registry.mjs';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const has = (n) => argv.includes('--' + n);
const repo = arg('repo', 'qshjjkdcs/Tritium');
const tag = arg('tag', 'fusion-sync');
const net = resolve(arg('net', 'net89perm.bin'));
const write = has('write');
const token = (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim();
const headers = { 'User-Agent': 'tritium-fusion-adopt', Accept: 'application/vnd.github+json' };
if (token) headers.Authorization = 'Bearer ' + token;
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const check = (cond, msg) => { if (!cond) throw new Error('invalid shared tritium champion: ' + msg); };

const relRes = await fetch(`https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`, { headers });
if (!relRes.ok) throw new Error(`fusion-sync release fetch failed: HTTP ${relRes.status}`);
const rel = await relRes.json();
const manifestAsset = (rel.assets || []).find(a => a.name === 'manifest-tritium.json');
check(manifestAsset, 'missing manifest-tritium.json');
const manRes = await fetch(manifestAsset.browser_download_url, { headers });
if (!manRes.ok) throw new Error(`manifest download failed: HTTP ${manRes.status}`);
const man = JSON.parse(Buffer.from(await manRes.arrayBuffer()).toString('utf8'));
check(man.schema === 'fusion-sync-manifest-v1', 'schema');
check(man.pipeline === 'tritium' && man.kind === 'nnue-champion', 'namespace/kind');
check(man.tag === tag, 'tag');
check(/^[a-f0-9]{64}$/.test(man.sha256 || ''), 'sha format');
check(man.asset === `tritium-nnue-${String(man.sha256).slice(0, 16)}.bin`, 'asset name');
check(man.size === NNUE_BYTES, 'NNUE byte size');
const asset = (rel.assets || []).find(a => a.name === man.asset);
check(asset && asset.size === man.size && (!asset.state || asset.state === 'uploaded'), 'asset missing or not uploaded');
const bufRes = await fetch(asset.browser_download_url, { headers });
if (!bufRes.ok) throw new Error(`asset download failed: HTTP ${bufRes.status}`);
const buf = Buffer.from(await bufRes.arrayBuffer());
check(buf.length === man.size, 'downloaded size');
const got = sha256(buf);
check(got === man.sha256, 'downloaded sha');

let current = null;
if (existsSync(net)) current = sha256(readFileSync(net));
if (current === got) {
  console.log(`up to date: ${net} already matches shared champion ${got.slice(0, 12)}`);
  process.exit(0);
}
if (!write) {
  console.log(`shared champion ${got.slice(0, 12)} differs from local ${current ? current.slice(0, 12) : 'missing'} (rerun with --write to adopt)`);
  process.exit(0);
}
const tmp = net + '.' + process.pid + '.tmp';
writeFileSync(tmp, buf);
renameSync(tmp, net);
console.log(`adopted shared champion ${got.slice(0, 12)} (${buf.length} bytes) -> ${net}`);
