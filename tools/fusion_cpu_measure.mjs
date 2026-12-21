// External CPU/GPU measurement for an isolated Fusion QC directory.
// Usage: node tools/fusion_cpu_measure.mjs <qc-dir> <minutes>
// Runs the real worker under fusion_jobcap (same args as the UI's Blackwell run),
// samples OS CPU + nvidia-smi every 250 ms and writes cpu.after.csv / gpu.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { cpus } from 'node:os';

const qc = resolve(process.argv[2] || 'dist/fusion-qc-graphs');
const minutes = Number(process.argv[3] || 5.5);
const extraArgs = process.argv.slice(4);
const py = process.env.TRITIUM_PYTHON || join(process.env.USERPROFILE || '', '.dsh', 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'python', 'python.exe');
const state = join(qc, 'fusion-status.json');
const runs = join(qc, 'fusion-runs');
mkdirSync(runs, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
try { writeFileSync(join(qc, 'fusion-status.before-last.json'), readFileSync(state)); } catch {}
try { const f = join(qc, 'cpu.after.csv'); if (existsSync(f)) writeFileSync(join(qc, 'cpu.after.prev.csv'), readFileSync(f)); } catch {}
try { const f = join(qc, 'gpu.after.csv'); if (existsSync(f)) writeFileSync(join(qc, 'gpu.after.prev.csv'), readFileSync(f)); } catch {}
try { const f = join(qc, 'fusion-status.json'); if (existsSync(f)) writeFileSync(join(qc, 'fusion-status.stale.before-last.json'), readFileSync(f)); } catch {}
try { const f = join(qc, 'fusion-status.json'); if (existsSync(f)) writeFileSync(join(qc, 'fusion-status.stale.json'), readFileSync(f)); } catch {}
import { unlinkSync } from 'node:fs'; try { unlinkSync(state); } catch {}

const worker = join(qc, 'tools', 'fusion_worker.mjs');
const jobcap = join(qc, 'tools', 'fusion_jobcap.exe');
const report = join(runs, 'fusion-jobcap.txt'), stats = join(runs, 'fusion-job-stats.txt');
const args = ['--percent', '95', '--report', report, '--stats', stats, '--', process.execPath, worker,
  '--minutes', String(minutes), '--cpu', '95', '--gpu', '95', '--gpu-cycle', '1', '--engine', join(qc, 'Tritium.exe'),
  '--dir', runs, '--status', state, '--lanes', '12', '--edition', 'blackwell', '--python', py,
  '--cap-enforced', '--jobcap-report', report, '--jobcap-stats', stats, ...extraArgs];
const t0 = Date.now();
const child = spawn(jobcap, args, { cwd: qc, env: { ...process.env, FUSION_SYNC: '0', TRITIUM_PLUGIN_STATE_DIR: qc },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let out = '', err = '';
child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { err += d; });
let closed = null; child.on('close', (code, signal) => { closed = { code, signal, at: Date.now() }; });
child.on('error', e => { err += String(e); });

function osTimes() { let idle = 0, total = 0; for (const c of cpus()) { const t = c.times; idle += t.idle; total += t.user + t.nice + t.sys + t.idle + t.irq; } return { idle, total }; }
let prev = osTimes(), prevT = Date.now();
let gpuCur = null;
const nv = spawn('nvidia-smi', ['--query-gpu=timestamp,utilization.gpu', '--format=csv,noheader,nounits', '-i', '0', '-lms', '250'], { windowsHide: true });
let gbuf = '';
nv.stdout.on('data', d => { gbuf += d; const ls = gbuf.split(/\r?\n/); gbuf = ls.pop(); for (const l of ls) { const p = l.split(',').map(s => s.trim()); if (p.length >= 2 && /^\d+$/.test(p[1])) gpuCur = Number(p[1]); } });
nv.on('error', () => {});

const cpuRows = [], gpuRows = [];
let timer = setInterval(() => {
  const now = osTimes(), t = (Date.now() - t0) / 1000;
  const dt = now.total - prev.total, di = now.idle - prev.idle;
  const pct = dt > 0 ? 100 * (1 - di / dt) : null;
  prev = now;
  let st = {}; try { st = JSON.parse(readFileSync(state, 'utf8')); } catch {}
  const c = st.controller || {};
  cpuRows.push([t.toFixed(3), pct == null ? '' : pct.toFixed(3), c.stage || '', c.lanes ?? '', st.lanesActive ?? '', st.cpuUtilPct ?? '', st.gpuUtilPct ?? '', st.state || '']);
  gpuRows.push([t.toFixed(3), gpuCur == null ? '' : gpuCur]);
  if (cpuRows.length % 40 === 0) console.log('t=' + Math.round(t) + 's', 'cpu=' + (pct == null ? '' : pct.toFixed(1)), 'stage=' + (c.stage || ''), 'lanes=' + (c.lanes ?? ''), 'state=' + (st.state || ''), 'remaining=' + (st.remainingSec ?? ''));
}, 250);
(async () => {
  while (closed === null) await new Promise(r => setTimeout(r, 500));
  clearInterval(timer); nv.kill();
  // one final sample after close
  const now = osTimes(), t = (Date.now() - t0) / 1000, dt = now.total - prev.total, di = now.idle - prev.idle;
  if (dt > 0) cpuRows.push([t.toFixed(3), (100 * (1 - di / dt)).toFixed(3), '', '', '', '', '', 'exited']);
  writeFileSync(join(qc, 'cpu.after.csv'), 'seconds,system_pct,stage,requested_lanes,lanes_active,worker_cpu_pct,worker_gpu_pct,state\n' + cpuRows.map(r => r.join(',')).join('\n') + '\n');
  writeFileSync(join(qc, 'gpu.after.csv'), 'seconds,device_pct\n' + gpuRows.map(r => r.join(',')).join('\n') + '\n');
  const v = cpuRows.map(r => Number(r[1])).filter(x => Number.isFinite(x) && x > 0);
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const ge90 = v.filter(x => x >= 90).length / v.length * 100, ge95 = v.filter(x => x >= 95).length / v.length * 100;
  console.log(`EXIT code=${closed.code} wall=${((closed.at - t0) / 1000).toFixed(1)}s samples=${v.length} min=${Math.min(...v).toFixed(1)} mean=${mean.toFixed(2)} max=${Math.max(...v).toFixed(1)} >=90=${ge90.toFixed(1)}% >=95=${ge95.toFixed(1)}%`);
  try { const s = JSON.parse(readFileSync(state, 'utf8')); console.log('final state', s.state, s.phase, 'cycles', s.cycles, 'games', s.games); const last = (s.lastCycle && { durationSec: s.lastCycle.durationSec, wallMs: s.lastCycle.wallMs, decision: s.lastCycle.decision }); console.log('lastCycle', JSON.stringify(last)); } catch {}
  console.log('stderr tail', err.slice(-800));
  process.exitCode = 0;
})();
