// Build the portable Fusion folder: Fusion.exe + UCI Tritium.exe + bundled
// node.exe + only the worker modules they import + fusion_jobcap.exe + the
// base NNUE + GPU trainer scripts. No system Node install or tools copy needed.
// Usage: node tools/package_fusion.mjs [--out dist/fusion-windows-x64] [--node path/to/node.exe] [--version 0.1.62]
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; };
const out = resolve(arg('out', join(root, 'dist', 'fusion-windows-x64')));
const nodeExe = resolve(arg('node', process.execPath));
const version = arg('version', '0.1.62');
if (out === root || !out.startsWith(root + sep)) throw new Error('--out must be a subdirectory of the repository');
if (existsSync(out)) rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const modules = new Set();
const entries = [
  'tools/fusion_worker.mjs', 'tools/fusion_cycle.mjs', 'tools/fusion_validate.mjs',
  'tools/fusion_label_search.mjs', 'tools/fusion_registry.mjs', 'tools/selftrain.mjs',
    'tools/fusion_sync.mjs', 'tools/fusion_meta_pipeline.mjs', 'tools/fusion_schedule.mjs'
];
for (const optional of ['tools/deuterium_pipeline.mjs', 'tools/xenon_pipeline.mjs']) if (existsSync(join(root, optional))) entries.push(optional);
function addModule(rel) {
  rel = rel.split(sep).join('/');
  if (modules.has(rel)) return;
  if (rel.includes('node_modules')) return;
  const full = join(root, rel);
  if (!existsSync(full)) throw new Error('missing import: ' + rel);
  modules.add(rel);
  if (!/\.(mjs|js)$/.test(rel)) return;
  const src = readFileSync(full, 'utf8');
  const re = /(?:from\s*|import\s*\(\s*)['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(src))) {
    const spec = m[1];
    if (!spec.startsWith('.')) continue;
    let target = relative(root, resolve(dirname(full), spec)).split(sep).join('/');
    if (target.includes('node_modules')) continue;
    if (!modules.has(target)) addModule(target);
  }
}
for (const e of entries) addModule(e);
const extra = arg('extra-modules', '');
if (extra) for (const e of extra.split(',')) if (e) addModule(e);

function copy(rel, dstRel = rel) {
  const src = join(root, rel), dst = join(out, dstRel);
  if (!existsSync(src)) throw new Error('missing ' + rel);
  mkdirSync(dirname(dst), { recursive: true });
  copyFileSync(src, dst);
}
for (const m of [...modules].sort()) copy(m);
for (const p of ['tools/fusion_torch_train.py', 'tools/fusion_verify_candidate.py', 'tools/fusion_label_search.mjs',
  'tools/fusion_jobcap.exe', 'tools/fusion_jobcap.cpp', 'tools/fusion_registry.mjs', 'tools/nnue_train.py',
  'tools/deuterium_sample_lichess.pgn', 'tools/deuterium_README.md']) {
  if (!existsSync(join(root, p))) throw new Error('missing ' + p); copy(p);
}
cpSync(join(root, 'tools', 'node_modules', 'chess.js'), join(out, 'tools', 'node_modules', 'chess.js'), { recursive: true });
// All four entry points dispatch by filename. Package a single build of the
// core so a stale sibling cannot silently select a different search version.
const core = resolve(arg('core', join(root, 'Tritium.exe')));
for (const name of ['Fusion.exe', 'Fusion-CPU.exe', 'Fusion-Ada.exe', 'Fusion-Blackwell.exe', 'Tritium.exe'])
  copyFileSync(core, join(out, name));
copy('net89perm.bin');
if (!existsSync(nodeExe)) throw new Error('node.exe not found: ' + nodeExe);
copyFileSync(nodeExe, join(out, 'node.exe'));
for (const m of [...modules].sort()) if (m.includes('/fusion_') && m.endsWith('.mjs')) copy(m);

if (argv.includes('--bundle')) {
  // Only runtime inputs, never local registries, credentials or models.
  execFileSync('tar', ['-a', '-cf', 'fusion-bundle.zip', 'tools', 'node.exe', 'net89perm.bin'], { cwd: out });
}
const readme = [
  `Tritium Fusion ${version} - portable Windows runtime`,
  '',
  'Run Fusion.exe. No Node.js installation is required; a Node runtime (node.exe) and the',
  'worker tools are included in this folder. The worker uses the sibling Tritium.exe for',
  'UCI self-play, labelling and validation games.',
  '',
  'What works immediately:',
  '  - Tritium self-play data generation (adaptive lanes) with the Windows Job Object CPU hard cap.',
  '  - Cumulative run storage under fusion-runs/ (resumable when restarted).',
  '',
  'GPU NNUE training additionally needs a Python 3.12 environment with PyTorch CUDA.',
  'Install that separately, then point FUSION_PYTHON at its python.exe before starting Fusion:',
  '  setx FUSION_PYTHON "C:\\path\\to\\python.exe"',
  '  (or set it only for one launch with:  set FUSION_PYTHON=...  then  Fusion.exe)',
  'Without FUSION_PYTHON the worker honestly runs data generation only; it does not fake GPU work.',
  'See FUSION_GPU_SETUP.md for the guided GPU setup.',
  '',
  'Training state, checkpoints, NNUE registry, validation reports and telemetry stay in fusion-runs/',
  'and fusion-status.json beside Fusion.exe. Public model sync is on by default.',
  'Set FUSION_SYNC=pull for downloads only or FUSION_SYNC=0 for offline use.',
  'Fusion.exe, Fusion-Ada.exe and Fusion-Blackwell.exe currently contain the same build;',
  'Ada/Blackwell edition names are informational and GPU selection is automatic at runtime.',
  'Fusion-CPU.exe forces CPU training. Restart the sibling Tritium engine after promotion.',
  ''
].join('\r\n');
writeFileSync(join(out, 'README-FUSION.txt'), readme);
writeFileSync(join(out, 'FUSION_GPU_SETUP.md'), [
  '# Fusion GPU setup (optional)',
  '',
  '1. Install Python 3.12 for Windows x64 from python.org (tick "Add python.exe to PATH").',
  '2. In a command prompt run:',
  '',
  '   python -m pip install --index-url https://download.pytorch.org/whl/cu128 torch',
  '',
  '3. Check CUDA is visible (prints True and the GPU name):',
  '',
  '   python -c "import torch; print(torch.cuda.is_available()); print(torch.cuda.get_device_name(0))"',
  '',
  '4. Set FUSION_PYTHON to that python.exe (setx for future sessions, or set for one session),',
  '   then start Fusion.exe and choose a CPU/GPU/time budget and Start.',
  '',
  'If CUDA is unavailable the trainer can still use --device cpu when invoked manually,',
  'but the desktop worker requests auto and will use CUDA when available. No GPU driver or',
  'PyTorch installation is bundled in this zip; only the Fusion worker and Node runtime are.',
  ''
].join('\r\n'));
const list = [...modules].sort().join('\n');
writeFileSync(join(out, 'runtime-manifest.txt'), `version=${version}\nnode=node.exe\nmodules:\n${list}\n`);
console.log(JSON.stringify({ out, version, nodeExe, modules: modules.size, files: [...modules] }));
