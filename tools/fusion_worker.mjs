// Tritium Fusion — local CPU training worker (first implementation).
// Runs Tritium self-play/data cycles until the time limit; writes status JSON.
// Usage: node tools/fusion_worker.mjs --minutes 30 --cpu 95 [--engine ./Tritium.exe]
// Budget: CPU % is recorded (<=95). GPU training is a separate PyTorch path (not yet).
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { runCycle } from './selftrain.mjs';
const scriptDir = dirname(fileURLToPath(import.meta.url));

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i >= 0 ? process.argv[i + 1] : d; };
const minutes = Math.max(1, Number(arg('minutes', 30)));
const cpu = Math.min(95, Math.max(1, Number(arg('cpu', 95))));
const engine = resolve(arg('engine', './Tritium.exe'));
const statusPath = resolve(arg('status', 'fusion-status.json'));
const dir = resolve(arg('dir', 'fusion-runs'));
const start = Date.now();
const end = start + minutes * 60000;
const python = arg('python', '');
const gpuCycleOn = arg('gpu-cycle', '1') !== '0';
let gpuCycleState = 'idle', gpuCycleLoss = null;

const lanes = Math.max(1, Math.min(16, Number(arg('lanes', 1))));
if (lanes > 1 && !process.argv.includes('--child-lane')) {
  const { spawn } = await import('node:child_process');
  mkdirSync(dir, { recursive: true });
  const jobs = [];
  for (let k = 0; k < lanes; k++) jobs.push(new Promise(res => {
    const c = spawn(process.execPath, [process.argv[1], '--minutes', String(minutes), '--cpu', String(Math.max(1, Math.floor(cpu / lanes))), '--engine', engine, '--dir', join(dir, 'lane' + k), '--status', join(dir, 'lane' + k + '.json'), '--child-lane'], { stdio: 'ignore' });
    c.on('exit', res);
  }));
  await Promise.all(jobs);
  let games = 0;
  for (let k = 0; k < lanes; k++) { try { games += Number(JSON.parse(readFileSync(join(dir, 'lane' + k + '.json'), 'utf8')).games) || 0; } catch {} }
  status({ state: 'completed', job: 'tritium-selfplay', games, lanes, reason: 'time limit reached' });
  process.exit(0);
}

function status(o) { try { writeFileSync(statusPath, JSON.stringify({ ...o, at: new Date().toISOString(), elapsedSec: Math.round((Date.now() - start) / 1000), remainingSec: Math.max(0, Math.round((end - Date.now()) / 1000)), budgetCpuPct: cpu }, null, 2)); } catch {} }

mkdirSync(dir, { recursive: true });
let games = 0;
const progressPath = join(dir, 'fusion-progress.json');
try { if (existsSync(progressPath)) games = Number(JSON.parse(readFileSync(progressPath,'utf8')).games) || 0; } catch {}
status({ state: 'running', job: 'tritium-selfplay', games });
while (Date.now() < end) {
  const run = join(dir, 'run-' + Date.now());
  mkdirSync(run, { recursive: true });
  try {
    await runCycle({ engine, version: 'fusion' + games, dir: run, games: 1, movetime: 50, maxPlies: 200, seed: 1 + games });
    games++;
    try { writeFileSync(progressPath, JSON.stringify({ games, dir })); } catch {}
    status({ state: 'running', job: 'tritium-selfplay', games, lastDir: run });
    if (python && gpuCycleOn && gpuCycleState !== 'done') {
      try {
        const head = readFileSync(join(run, 'dataset.jsonl'), 'utf8').split('\n')[0];
        if (head.includes('"split":"train"')) {
          gpuCycleState = 'running';
          status({ state: 'running', job: 'tritium-selfplay', games, lastDir: run, gpuCycle: gpuCycleState });
          const c = spawnSync(process.execPath, [join(scriptDir, 'fusion_cycle.mjs'), '--run', run, '--engine', engine, '--python', python, '--outdir', join(dir, 'gpu-cycle')], { encoding: 'utf8' });
          if (c.status === 0) { gpuCycleState = 'done'; const m = /"losses":\[([^\]]*)\]/.exec(c.stdout || ''); gpuCycleLoss = m ? m[1] : ''; }
          else { gpuCycleState = 'error'; console.error((c.stderr || '').slice(-300)); }
        }
      } catch (e) { gpuCycleState = 'error'; console.error(e); }
    }
  } catch (e) {
    status({ state: 'error', message: String(e && e.message || e), games });
    process.exitCode = 1;
    break;
  }
}
status({ state: 'completed', job: 'tritium-selfplay', games, reason: 'time limit reached', gpuCycle: gpuCycleState, gpuLoss: gpuCycleLoss });
