// Reproducible Windows Job Object CPU-cap probe (uses Node worker threads only).
// Parent: node tools/fusion_cpu_probe.mjs --percent 95 --seconds 8 [--jobcap tools/fusion_jobcap.exe] [--stats path]
// Child:  node tools/fusion_cpu_probe.mjs --burn <seconds> <threads>
import os from 'node:os';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, workerData } from 'node:worker_threads';

const me = fileURLToPath(import.meta.url);
if (!isMainThread) {
  const end = Date.now() + workerData.seconds * 1000;
  let x = 1.1;
  while (Date.now() < end) for (let i = 0; i < 200000; i++) x = Math.sqrt(x * 1.0000001 + 1.0);
  process.exit(0);
}
if (process.argv[2] === '--burn') {
  const seconds = Number(process.argv[3] || 8), threads = Number(process.argv[4] || os.cpus().length);
  const ws = []; for (let i = 0; i < threads; i++) ws.push(new Worker(me, { workerData: { seconds } }));
  await Promise.all(ws.map(w => new Promise(r => w.on('exit', r))));
} else {
  let percent = 95, seconds = 8, jobcap = join(dirname(me), 'fusion_jobcap.exe'), stats = '';
  for (let i = 2; i < process.argv.length; i += 2) {
    const v = process.argv[i + 1];
    if (process.argv[i] === '--percent') percent = Number(v);
    else if (process.argv[i] === '--seconds') seconds = Number(v);
    else if (process.argv[i] === '--jobcap') jobcap = resolve(v);
    else if (process.argv[i] === '--stats') stats = resolve(v);
    else throw new Error('unknown argument ' + process.argv[i]);
  }
  if (!existsSync(jobcap)) throw new Error('jobcap missing: ' + jobcap);
  let cleanup = null;
  if (!stats) { cleanup = mkdtempSync(join(tmpdir(), 'fusion-cpu-probe-')); stats = join(cleanup, 'stats.txt'); }
  rmSync(stats, { force: true });
  const c = spawn(jobcap, ['--percent', String(percent), '--stats', stats, '--', process.execPath, me, '--burn', String(seconds), String(os.cpus().length)], { stdio: 'inherit' });
  const code = await new Promise(r => c.on('close', r));
  const kv = {}; for (const line of readFileSync(stats, 'utf8').split(/\r?\n/)) { const i = line.indexOf('='); if (i > 0) kv[line.slice(0, i)] = line.slice(i + 1); }
  const logical = os.cpus().length;
  const result = { percent, requestedSeconds: seconds, exitCode: code, cpuMs: Math.round(Number(kv.cpuTime100ns) / 10000), wallMs: Number(kv.wallMs),
    logicalCpus: logical, averagePctOfMachine: Math.round(Number(kv.cpuTime100ns) / 10000 / Number(kv.wallMs) / logical * 1000) / 10,
    statsReport: stats };
  console.log(JSON.stringify(result));
  if (cleanup) rmSync(cleanup, { recursive: true, force: true });
}
