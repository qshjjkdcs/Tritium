// Fusion sync regression check — run after every Tritium/Xenon/Deuterium change batch
// and before any release. Read-only against remote (status + pull into temp dir).
// Usage: node tools/fusion_sync_regression.mjs [--state-dir fusion-runs/nnue] [--engine ./Tritium.exe]
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '..');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i >= 0 ? process.argv[i + 1] : d; };
const stateDir = resolve(arg('state-dir', join(root, 'fusion-runs', 'nnue')));
const engine = resolve(arg('engine', join(root, 'Tritium.exe')));
const node = process.execPath;
const sync = join(here, 'fusion_sync.mjs');
const failures = [];
const ok = (cond, msg) => { if (!cond) failures.push(msg); console.log((cond ? 'PASS ' : 'FAIL ') + msg); };

// 1) Remote/local manifests in sync for all three pipelines.
const statusOut = execFileSync(node, [sync, 'status', '--state-dir', stateDir], { encoding: 'utf8', cwd: root, timeout: 120000 });
console.log(statusOut.trim());
for (const p of ['tritium', 'deuterium', 'xenon']) ok(new RegExp(`${p}: .* in-sync`).test(statusOut), `${p} local/remote manifest in-sync`);

// 2) Pull into a fresh device-B directory; SHA-verified downloads must occur.
const tmp = mkdtempSync(join(tmpdir(), 'fusion-sync-regression-'));
try {
  const pullOut = execFileSync(node, [sync, 'pull', '--state-dir', join(tmp, 'nnue'), '--incoming-dir', join(tmp, 'incoming')], { encoding: 'utf8', cwd: root, timeout: 300000 });
  console.log(pullOut.trim());
  for (const p of ['tritium', 'deuterium', 'xenon']) ok(pullOut.includes(`${p}: downloaded`) && /sha verified/.test(pullOut), `${p} fresh pull downloaded + SHA verified`);
  const incoming = readdirSync(join(tmp, 'incoming'));
  ok(incoming.some(f => /^tritium-.*\.bin$/.test(f)) && incoming.some(f => /^deuterium-.*\.json$/.test(f)) && incoming.some(f => /^xenon-.*\.json$/.test(f)), 'three pipeline namespaces downloaded separately');
} catch (e) { failures.push('pull: ' + String(e.message || e)); console.log('FAIL pull: ' + String(e.message || e)); }
finally { try { rmSync(tmp, { recursive: true, force: true }); } catch {} }

// 3) Engine must load fusion-runs/nnue/active.bin when present (UCI output).
try {
  const out = await new Promise((resolvePromise, reject) => {
    const p = spawn(engine, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    let text = '';
    p.stdout.on('data', d => { text += d.toString(); });
    p.stderr.on('data', d => { text += d.toString(); });
    p.on('error', reject);
    p.on('close', () => resolvePromise(text));
    p.stdin.write('uci\nquit\n'); p.stdin.end();
    setTimeout(() => { try { p.kill(); } catch {} }, 20000);
  });
  const m = /EvalFile loaded (.*active\.bin)/i.exec(out);
  ok(!!m, 'engine UCI prints EvalFile loaded ...active.bin' + (m ? ' (' + m[1].trim() + ')' : ''));
} catch (e) { failures.push('engine load: ' + String(e.message || e)); console.log('FAIL engine load: ' + String(e.message || e)); }

// 4) Namespaces must not be mixed: tritium NNUE is a .bin, deuterium/xenon models are JSON in their own files.
try {
  const t = readFileSync(join(stateDir, 'active.bin'));
  ok(t.length > 1000000, 'tritium active.bin is a large NNUE file');
  const d = JSON.parse(readFileSync(join(stateDir, 'deuterium-model.json'), 'utf8'));
  const x = JSON.parse(readFileSync(join(stateDir, 'xenon-policy.json'), 'utf8'));
  ok(!!d && !!x, 'deuterium-model.json and xenon-policy.json are separate JSON models');
} catch (e) { failures.push('separation: ' + String(e.message || e)); console.log('FAIL separation: ' + String(e.message || e)); }

if (failures.length) { console.error('\nSYNC REGRESSION: FAIL (' + failures.length + ' failures)'); process.exit(1); }
console.log('\nSYNC REGRESSION: PASS');
