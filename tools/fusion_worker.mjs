// Tritium Fusion scheduler/worker v2.
//
// Design:
// - The parent orchestrates. It runs short self-play bursts in parallel lane
//   processes, then labels/trains/validates the new positions on the GPU while
//   the lanes are quiescent (so engine matches are not distorted by CPU load).
// - A single Windows Job Object (tools/fusion_jobcap.exe) caps the aggregate
//   CPU of the whole worker subtree at --cpu percent (<=95).
// - All runs are cumulative on disk: labelled positions, train/val split,
//   trainer.pt, candidate.bin, NNUE registry, validation reports.
// - Status JSON is honest live telemetry sampled from the actual processes,
//   Windows CPU counters (os.cpus deltas), RAM, nvidia-smi and trainer output.
//
// UI usage is handled in deuterium_gui.cpp:
//   fusion_jobcap.exe --percent 95 --report ... -- node fusion_worker.mjs ...
// Direct CLI runs (without --cap-enforced) re-exec themselves under jobcap.
import {
  appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { ensureRegistry } from './fusion_registry.mjs';
import { hpChoose, hpRecord } from './fusion_hparam_search.mjs';

const scriptPath = fileURLToPath(import.meta.url);
const scriptDir = dirname(scriptPath);
const rawArgs = process.argv.slice(2);
const arg = (n, d) => { const i = rawArgs.indexOf('--' + n); return i >= 0 && rawArgs[i + 1] !== undefined ? rawArgs[i + 1] : d; };
const has = n => rawArgs.includes('--' + n);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const num = (n, d) => { const v = Number(arg(n, String(d))); return Number.isFinite(v) ? v : d; };

const minutes = Math.max(0.02, num('minutes', 30));
const cpu = clamp(num('cpu', 95), 1, 95);
const gpuBudget = clamp(num('gpu', 95), 0, 95);
const engine = resolve(arg('engine', join(scriptDir, '..', 'Tritium.exe')));
const statusPath = resolve(arg('status', 'fusion-status.json'));
const dir = resolve(arg('dir', 'fusion-runs'));
const lanes = clamp(Math.trunc(num('lanes', 1)), 1, 32);
const pythonRaw = arg('python', '');
const python = pythonRaw && existsSync(pythonRaw) ? pythonRaw : '';
const gpuCycleOn = arg('gpu-cycle', '1') !== '0' && !!python;
const baseNet = resolve(arg('base-net', join(scriptDir, '..', 'net89perm.bin')));
const stateDir = resolve(arg('state-dir', join(dir, 'nnue')));
const cycleDir = resolve(arg('cycle-dir', join(dir, 'gpu-cycle')));
const cycleStatusPath = join(dir, 'cycle-live-status.json');
const batchSec = clamp(num('batch-sec', 12), 1, 120);
const cycleReserveSec = clamp(num('cycle-reserve-sec', 8), 1, 120);
const labelLimit = Math.trunc(num('label-limit', 192));
const cycleDepth = Math.trunc(num('depth', 5));
const cycleEpochs = Math.trunc(num('epochs', 300));
const cycleLr = num('lr', 0.001);
const trainSeed = Math.trunc(num('train-seed', 20261221));
const matchSeed = Math.trunc(num('seed', 1));
const valGames = Math.trunc(num('val-games', 32));
const valMovetime = Math.trunc(num('val-movetime', 30));
const valMaxPlies = Math.trunc(num('val-max-plies', 100));
const syncOn = arg('sync', '1') !== '0' && existsSync(join(scriptDir, 'fusion_sync.mjs'));
function runFusionSync(mode) {
  if (!syncOn) return null;
  const r = spawnSync(process.execPath, [join(scriptDir, 'fusion_sync.mjs'), mode, '--state-dir', stateDir, '--pipeline', 'all'], { encoding: 'utf8', timeout: 180000 });
  return { mode, at: new Date().toISOString(), ok: r.status === 0, code: r.status,
    message: String(r.status === 0 ? (r.stdout || '') : (r.stderr || r.stdout || '')).trim().slice(-1200) };
}
// A pulled remote Tritium champion is only a CANDIDATE here: it must pass the
// same local validation gate before it can become active.bin.
function consumeIncomingTritium() {
  if (!syncOn) return null;
  const incomingDirectory = join(dir, 'sync', 'incoming');
  const inc = join(incomingDirectory, 'incoming-tritium.json');
  if (!existsSync(inc)) return null;
  let rec;
  try { rec = JSON.parse(readFileSync(inc, 'utf8')); } catch { return null; }
  if (!rec || !rec.file || !rec.sha256 || !existsSync(rec.file)) return null;
  const lastPath = join(incomingDirectory, 'last-remote-validation.json');
  try { const last = JSON.parse(readFileSync(lastPath, 'utf8')); if (last.sha256 === rec.sha256) return last; } catch {}
  const r = spawnSync(process.execPath, [join(scriptDir, 'fusion_validate.mjs'), '--state-dir', stateDir, '--base-net', baseNet,
    '--candidate', rec.file, '--engine', engine, '--games', String(valGames), '--movetime', String(valMovetime),
    '--max-plies', String(valMaxPlies), '--seed', String(matchSeed)], { encoding: 'utf8', timeout: 600000 });
  const result = { at: new Date().toISOString(), sha256: rec.sha256, candidate: rec.file, code: r.status,
    output: String((r.stdout || '') + '\n' + (r.stderr || '')).trim().slice(-2000) };
  try { writeFileSync(lastPath, JSON.stringify(result, null, 2) + '\n'); } catch {}
  return result;
}
// Optional LLM-style training methods for the two structured (GBDT) students.
// Defaults preserve the measured v0.1.60 models; opt in from the CLI.
const deuteriumClassWeight = arg('deuterium-class-weight', 'none');
const deuteriumLabelSmoothing = num('deuterium-label-smoothing', 0);
const deuteriumHardExampleGamma = num('deuterium-hard-example-gamma', 0);
const deuteriumSubsample = num('deuterium-subsample', 1);
const deuteriumFeatureSubsample = num('deuterium-feature-subsample', 1);
const xenonBurstWeight = num('xenon-burst-weight', 1);
const xenonHardExampleGamma = num('xenon-hard-example-gamma', 0);
const deuteriumMethodOptions = deuteriumClassWeight !== 'none' || deuteriumLabelSmoothing !== 0 ||
  deuteriumHardExampleGamma !== 0 || deuteriumSubsample !== 1 || deuteriumFeatureSubsample !== 1;
const xenonMethodOptions = xenonBurstWeight !== 1 || xenonHardExampleGamma !== 0;
const jobcapExe = resolve(arg('jobcap', join(scriptDir, 'fusion_jobcap.exe')));
const jobcapReportArg = arg('jobcap-report', join(dir, 'fusion-jobcap.txt'));
const childLane = has('child-lane');
const laneId = Math.trunc(num('lane-id', 0));
const netPath = arg('net', '') ? resolve(arg('net', '')) : '';

const writeJsonAtomic = (path, obj) => {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = path + '.' + process.pid + '.tmp';
  writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n');
  try { renameSync(tmp, path); } catch { try { rmSync(path, { force: true }); renameSync(tmp, path); } catch {} }
};
const readJson = (path, fallback = null) => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return fallback; } };

// ---------------------------------------------------------------------------
// Child lane: pure self-play only. It never trains, validates, or modifies the
// registry; the parent owns all GPU/registry transitions.
// ---------------------------------------------------------------------------
async function runLane() {
  const { runCycle } = await import('./selftrain.mjs');
  mkdirSync(dir, { recursive: true });
  const progressPath = join(dir, 'fusion-progress.json');
  let progress = readJson(progressPath, {}) || {};
  let games = Number(progress.games) || 0;
  let positions = Number(progress.positions) || 0;
  const start = Date.now();
  const end = start + minutes * 60000;
  let lastDir = null, lastPositions = 0;
  const laneStatus = (state, patch = {}) => writeJsonAtomic(statusPath, {
    schema: 'fusion-lane-status-v2', state, job: 'tritium-selfplay', laneId, games, positions, lastDir, lastPositions,
    at: new Date().toISOString(), elapsedSec: Math.round((Date.now() - start) / 100) / 10,
    remainingSec: Math.max(0, Math.round((end - Date.now()) / 100) / 10), budgetCpuPct: cpu,
    ...(netPath ? { evalFile: netPath } : {}), ...patch
  });
  mkdirSync(dir, { recursive: true });
  laneStatus('running');
  try {
    while (Date.now() < end) {
      const runDir = join(dir, 'run-' + Date.now());
      if (existsSync(runDir)) { await sleep(2); continue; }
      mkdirSync(runDir, { recursive: true });
      const r = await runCycle({ engine, version: `fusion-l${laneId}-${games}`, dir: runDir, games: 1,
        movetime: 50, maxPlies: 200, seed: 1 + games * 7 + laneId * 104729, evalFile: netPath || null });
      games++;
      positions += Number(r.stats?.records) || 0;
      lastDir = runDir; lastPositions = Number(r.stats?.records) || 0;
      writeJsonAtomic(progressPath, { games, positions, dir, laneId, updatedAt: new Date().toISOString() });
      laneStatus('running');
    }
    laneStatus('completed', { reason: 'time limit reached' });
    process.exit(0);
  } catch (e) {
    laneStatus('error', { message: String(e && e.message || e) });
    process.exit(1);
  }
}

if (childLane) {
  await runLane();
} else {
  // ---------------------------------------------------------------- cap auto-wrap
  const capEnforcedFlag = has('cap-enforced');
  if (!capEnforcedFlag && arg('jobcap', '1') !== '0') {
    if (existsSync(jobcapExe)) {
      mkdirSync(dir, { recursive: true });
      const reportPath = join(dir, 'fusion-jobcap.txt');
      const statsPath = join(dir, 'fusion-job-stats.txt');
      const r = spawnSync(jobcapExe, ['--percent', String(cpu), '--report', reportPath, '--stats', statsPath, '--', process.execPath, scriptPath, ...rawArgs, '--cap-enforced', '--jobcap-report', reportPath, '--jobcap-stats', statsPath],
        { stdio: 'inherit', cwd: process.cwd() });
      process.exit(typeof r.status === 'number' ? r.status : 1);
    }
    console.error('fusion_worker: tools/fusion_jobcap.exe missing; refusing to run without the CPU hard cap (pass --jobcap 0 to override explicitly)');
    try {
      mkdirSync(dir, { recursive: true });
      writeJsonAtomic(statusPath, { schema: 'fusion-worker-status-v2', state: 'error', job: 'fusion-scheduler',
        message: 'CPU cap helper (fusion_jobcap.exe) missing; refusing to run uncapped', at: new Date().toISOString() });
    } catch {}
    process.exit(3);
  }

  await runParent();
}

async function runParent() {
  mkdirSync(dir, { recursive: true });
  mkdirSync(stateDir, { recursive: true });
  mkdirSync(cycleDir, { recursive: true });
  let registry;
  try { registry = ensureRegistry(stateDir, baseNet); }
  catch (e) { writeJsonAtomic(statusPath, { schema: 'fusion-worker-status-v2', state: 'error', job: 'fusion-scheduler', message: String(e.message || e), at: new Date().toISOString() }); console.error(e); process.exit(1); }
  const activeNet = join(stateDir, 'active.bin');
  const start = Date.now();
  const end = start + minutes * 60000;
  const progressPath = join(dir, 'fusion-progress.json');
  const processedPath = join(dir, 'processed-runs.json');
  let rootProgress = readJson(progressPath, {}) || {};
  let processed = new Set(Array.isArray(readJson(processedPath, [])) ? readJson(processedPath, []) : []);

  // ---- persisted state + resume -------------------------------------------------
  const initialLaneSnap = laneSnapshots();
  const initialGames = Math.max(0, Number(rootProgress.games) || 0, initialLaneSnap.games);
  const initialPositions = Math.max(0, Number(rootProgress.positions) || 0, initialLaneSnap.positions);
  const gameOffset = Math.max(0, initialGames - initialLaneSnap.games);
  const positionOffset = Math.max(0, initialPositions - initialLaneSnap.positions);
  let cycles = Number(rootProgress.cycles) || 0;
  let liveGames = initialGames, livePositions = initialPositions;

  // ---------------------------------------------------------------- telemetry
  let lastCpu = cpuTimes();
  let cpuUtilPct = null;
  const cpuSamples = { sum: 0, count: 0, max: 0 };
  const gpuSamples = { sum: 0, count: 0, max: 0, vramMax: 0 };
  let jobCpuPrev = null, jobCpuUtilPct = null;
  const jobCpuSamples = { sum: 0, count: 0, max: 0 };
  let gpuUnavailable = arg('gpu-probe', '1') === '0';
  let gpuSample = { gpuName: null, gpuUtilPct: null, vramUsedMiB: null, vramTotalMiB: null };
  let lastGpuAt = 0;
  function cpuTimes() {
    let idle = 0, total = 0;
    for (const c of os.cpus()) { const t = c.times; const sum = t.user + t.nice + t.sys + t.idle + t.irq; idle += t.idle; total += sum; }
    return { idle, total };
  }
  function sampleCpu() {
    const now = cpuTimes();
    const dt = now.total - lastCpu.total, di = now.idle - lastCpu.idle;
    if (dt > 0) cpuUtilPct = clamp(100 * (1 - di / dt), 0, 100);
    lastCpu = now;
  }
  function probeGpu() {
    if (gpuUnavailable || Date.now() - lastGpuAt < 200) return;
    lastGpuAt = Date.now();
    try {
      const r = spawnSync('nvidia-smi', ['--query-gpu=name,utilization.gpu,memory.used,memory.total', '--format=csv,noheader,nounits'], { encoding: 'utf8', timeout: 1500, windowsHide: true });
      if (r.error || r.status !== 0 || !r.stdout) { gpuUnavailable = true; return; }
      const line = r.stdout.trim().split(/\r?\n/)[0];
      const parts = line.split(',').map(s => s.trim());
      if (parts.length >= 4) {
        const u = Number(parts[parts.length - 3]), used = Number(parts[parts.length - 2]), total = Number(parts[parts.length - 1]);
        gpuSample = { gpuName: parts.slice(0, parts.length - 3).join(', '), gpuUtilPct: Number.isFinite(u) ? u : null,
          vramUsedMiB: Number.isFinite(used) ? used : null, vramTotalMiB: Number.isFinite(total) ? total : null };
      }
    } catch { gpuUnavailable = true; }
  }
  const jobcapStatsPath = resolve(arg('jobcap-stats', join(dir, 'fusion-job-stats.txt')));
  function sampleJobCpu() {
    if (!jobcap.enforced) return;
    const txt = existsSync(jobcapStatsPath) ? readFileSync(jobcapStatsPath, 'utf8') : '';
    const kv = {};
    for (const line of txt.split(/\r?\n/)) { const i = line.indexOf('='); if (i > 0) kv[line.slice(0, i)] = line.slice(i + 1); }
    const cpuTicks = Number(kv.cpuTime100ns), wallMs = Number(kv.wallMs);
    if (!Number.isFinite(cpuTicks) || !Number.isFinite(wallMs)) return;
    if (jobCpuPrev && wallMs > jobCpuPrev.wallMs && cpuTicks >= jobCpuPrev.cpuTicks) {
      const pct = clamp(((cpuTicks - jobCpuPrev.cpuTicks) / 10000) / (wallMs - jobCpuPrev.wallMs) / os.cpus().length * 100, 0, 100);
      jobCpuUtilPct = pct; jobCpuSamples.sum += pct; jobCpuSamples.count++; jobCpuSamples.max = Math.max(jobCpuSamples.max, pct);
      jobcap.observedMaxPct = Math.round(jobCpuSamples.max * 10) / 10;
      jobcap.observedAvgPct = Math.round(jobCpuSamples.sum / jobCpuSamples.count * 10) / 10;
    }
    jobCpuPrev = { cpuTicks, wallMs };
    jobcap.activeProcesses = Number(kv.activeProcesses) || 0;
  }
  let jobcap = { requestedPct: cpu, enforced: false, helper: 'tools/fusion_jobcap.exe', reportPath: jobcapReportArg, statsPath: jobcapStatsPath };
  if (has('cap-enforced') && arg('jobcap', '1') !== '0') {
    try {
      const rp = resolve(jobcapReportArg), txt = existsSync(rp) ? readFileSync(rp, 'utf8') : '';
      const m = /percent=(\d+)/.exec(txt);
      jobcap.enforced = /enforced=1/.test(txt) && !!m && Number(m[1]) === cpu;
      if (!jobcap.enforced) jobcap.error = 'jobcap report missing or percent mismatch';
      const pid = /childPid=(\d+)/.exec(txt); if (pid) jobcap.supervisorChildPid = Number(pid[1]);
    } catch { jobcap.error = 'could not read jobcap report'; }
  } else if (arg('jobcap', '1') === '0') jobcap.error = 'jobcap disabled';
  else if (!existsSync(jobcapExe)) jobcap.error = 'fusion_jobcap.exe missing';

  const selectTrainer = m => m ? {
    schema: m.schema, backend: m.backend, deviceName: m.deviceName, trainLoss: m.trainLoss, valLoss: m.valLoss,
    trainMse: m.trainMse ?? null, valMse: m.valMse ?? null, trainWdl: m.trainWdl ?? null, valWdl: m.valWdl ?? null,
    evalWeight: m.evalWeight ?? null, wdlWeight: m.wdlWeight ?? null, amp: m.amp ?? null,
    precomputedSparseIndices: m.precomputedSparseIndices ?? null, weightedObjective: m.weightedObjective || null,
    epoch: m.epoch, epochsRun: m.epochsRun, trainRows: m.trainRows, valRows: m.valRows, rowsPerSec: m.rowsPerSec,
    samplesPerSec: m.samplesPerSec, trainSec: m.trainSec, prepSec: m.prepSec, vramPeakBytes: m.vramPeakBytes,
    checkpoint: m.checkpoint, candidate: m.candidate, lr: m.lr, torch: m.torch, history: m.history || []
  } : null;
  const selectValidation = v => v ? { candidateId: v.candidateId, championId: v.championId, decision: v.decision,
    accepted: v.gate ? !!v.gate.accepted : false, reason: v.gate?.reason || v.reason || null, score: v.gate?.score ?? null,
    elo: v.gate?.elo ?? null, elo95: v.gate?.elo95 ?? null, gamesPlayed: v.gamesPlayed ?? null, wallMs: v.wallMs ?? null,
    reasonText: v.error || null } : null;
  const lastSavedTrain = readJson(join(cycleDir, 'last-train.json'), null);
  const lastSavedCycle = readJson(join(cycleDir, 'cycle-report.json'), null);
  if (!cycles) cycles = countHistory(cycleDir);
  function countHistory(cdir) { try { return readFileSync(join(cdir, 'cycle-history.jsonl'), 'utf8').split(/\r?\n/).filter(Boolean).length; } catch { return 0; } }

  const editionArg = arg('edition', '').toLowerCase();
  const edition = (editionArg === 'ada' || editionArg === 'blackwell') ? editionArg : (/ada/i.test(engine) ? 'ada' : /blackwell/i.test(engine) ? 'blackwell' : 'generic');
  const statusData = {
    schema: 'fusion-worker-status-v2', edition, state: 'running', job: 'fusion-scheduler', phase: 'starting',
    startedAt: new Date(start).toISOString(), lanes,
    cycles, games: initialGames, positions: initialPositions, gamesThisRun: 0,
    jobs: { tritium: { state: 'starting' }, deuterium: { state: 'not-configured' }, xenon: { state: 'not-configured' } },
    backend: gpuCycleOn ? 'starting' : 'tritium-selfplay-only',
    gpuCycle: gpuCycleOn ? 'idle' : 'disabled', gpuLoss: lastSavedTrain?.trainLoss ?? null,
    python: python || null, engine, dir, stateDir, activeNet,
    cpuCap: jobcap, gpuBudgetPct: gpuBudget, gpuBudgetEnforced: false,
    trainer: selectTrainer(lastSavedTrain), lastCycle: lastSavedCycle && lastSavedCycle.schema === 'fusion-cycle-v2' ? {
      at: lastSavedCycle.at, decision: lastSavedCycle.decision, counts: lastSavedCycle.counts || null,
      validation: selectValidation(lastSavedCycle.validation), durationSec: lastSavedCycle.durationSec
    } : null,
    lastValidation: lastSavedCycle ? selectValidation(lastSavedCycle.validation) : null,
    dataset: lastSavedCycle?.counts || { labelledRows: 0, trainRows: 0, valRows: 0, testRows: 0 },
    lastCheckpoint: lastSavedTrain?.checkpoint || null,
    trainingMethods: lastSavedCycle?.methods || null,
    note: gpuCycleOn ? null : (python ? 'GPU cycle disabled' : 'python not configured; self-play data generation only'),
  };
  const telemetry = {
    cpuUtilPct: null, ramUsedPct: null, ramUsedMiB: null, ramTotalMiB: null, workerRssMiB: null,
    gpuName: null, gpuUtilPct: null, vramUsedMiB: null, vramTotalMiB: null, cpuCap: jobcap,
    fusionCpuUtilPct: null, fusionCpuAvgPct: null, fusionCpuMaxPct: null,
    sampledAt: null,
  };
  function publish(patch = {}, forceGpu = false) {
    Object.assign(statusData, patch);
    sampleCpu();
    if (forceGpu) lastGpuAt = 0;
    probeGpu();
    sampleJobCpu();
    const totalMem = os.totalmem(), freeMem = os.freemem();
    const ramUsed = totalMem - freeMem;
    Object.assign(telemetry, { cpuUtilPct: cpuUtilPct == null ? null : Math.round(cpuUtilPct * 10) / 10,
      ramUsedPct: Math.round(ramUsed / totalMem * 1000) / 10, ramUsedMiB: Math.round(ramUsed / 1048576),
      ramTotalMiB: Math.round(totalMem / 1048576), workerRssMiB: Math.round(process.memoryUsage().rss / 1048576),
      gpuName: gpuSample.gpuName, gpuUtilPct: gpuSample.gpuUtilPct, vramUsedMiB: gpuSample.vramUsedMiB,
      vramTotalMiB: gpuSample.vramTotalMiB, cpuCap: jobcap, sampledAt: new Date().toISOString() });
    Object.assign(telemetry, { fusionCpuUtilPct: jobCpuUtilPct == null ? null : Math.round(jobCpuUtilPct * 10) / 10,
      fusionCpuAvgPct: jobCpuSamples.count ? Math.round(jobCpuSamples.sum / jobCpuSamples.count * 10) / 10 : null,
      fusionCpuMaxPct: jobCpuSamples.count ? Math.round(jobCpuSamples.max * 10) / 10 : null });
    if (cpuUtilPct != null) {
      cpuSamples.sum += cpuUtilPct; cpuSamples.count++; cpuSamples.max = Math.max(cpuSamples.max, cpuUtilPct);
    }
    if (gpuSample.gpuUtilPct != null) {
      gpuSamples.sum += gpuSample.gpuUtilPct; gpuSamples.count++;
      gpuSamples.max = Math.max(gpuSamples.max, gpuSample.gpuUtilPct);
    }
    if (gpuSample.vramUsedMiB != null) gpuSamples.vramMax = Math.max(gpuSamples.vramMax, gpuSample.vramUsedMiB);
    Object.assign(telemetry, {
      cpuAvgPct: cpuSamples.count ? Math.round(cpuSamples.sum / cpuSamples.count * 10) / 10 : null,
      cpuMaxPct: cpuSamples.count ? Math.round(cpuSamples.max * 10) / 10 : null,
      gpuAvgPct: gpuSamples.count ? Math.round(gpuSamples.sum / gpuSamples.count * 10) / 10 : null,
      gpuMaxPct: gpuSamples.count ? Math.round(gpuSamples.max * 10) / 10 : null,
      vramPeakMiB: gpuSamples.count ? gpuSamples.vramMax : null,
    });
    const now = Date.now();
    Object.assign(statusData, {
      at: new Date(now).toISOString(), elapsedSec: Math.round((now - start) / 100) / 10,
      remainingSec: Math.max(0, Math.round((end - now) / 100) / 10), budgetCpuPct: cpu,
      cycles, games: liveGames, positions: livePositions, gamesThisRun: Math.max(0, liveGames - initialGames),
      positionsThisRun: Math.max(0, livePositions - initialPositions),
      positionsPerSec: now > start ? Math.round(Math.max(0, livePositions - initialPositions) / ((now - start) / 1000) * 10) / 10 : 0,
      cpuUtilPct: telemetry.cpuUtilPct, gpuUtilPct: telemetry.gpuUtilPct, ramUsedPct: telemetry.ramUsedPct,
      fusionCpuUtilPct: telemetry.fusionCpuUtilPct, vramUsedMiB: telemetry.vramUsedMiB, telemetry,
    });
    try { writeJsonAtomic(statusPath, statusData); } catch {}
  }
  function persistProgress() {
    try { writeJsonAtomic(progressPath, { games: liveGames, positions: livePositions, cycles, updatedAt: new Date().toISOString(), dir, lanes }); } catch {}
  }
  function persistProcessed() { try { writeJsonAtomic(processedPath, [...processed].sort()); } catch {} }

  // ------------------------------------------------------------- run discovery
  function laneSnapshots() {
    let games = 0, positions = 0, active = 0;
    for (let k = 0; k < lanes; ++k) {
      const s = readJson(join(dir, `lane${k}.json`), null);
      if (!s) continue;
      games += Number(s.games) || 0; positions += Number(s.positions) || 0;
      if (s.state === 'running') active++;
    }
    return { games, positions, active };
  }
  function refreshLaneTelemetry() {
    const s = laneSnapshots();
    liveGames = gameOffset + s.games; livePositions = positionOffset + s.positions;
    return s;
  }
  function scanRuns() {
    const out = [];
    for (let k = 0; k < lanes; ++k) {
      const laneDir = join(dir, 'lane' + k);
      if (!existsSync(laneDir)) continue;
      let names = [];
      try { names = readdirSync(laneDir).filter(n => /^run-/.test(n)).sort(); } catch {}
      for (const name of names) {
        const full = join(laneDir, name);
        if (!existsSync(join(full, 'dataset.jsonl')) || !existsSync(join(full, 'selfplay.meta.json'))) continue;
        const rel = `lane${k}/${name}`;
        try { out.push({ rel, full, lane: k, name, mtime: statSync(full).mtimeMs }); } catch {}
      }
    }
    // Overlap lanes run during the GPU/label/validate cycle (dir names bg-lane*).
    try {
      for (const dn of readdirSync(dir)) {
        if (!/^bg-lane\d+$/.test(dn)) continue;
        const laneDir = join(dir, dn);
        let names = [];
        try { names = readdirSync(laneDir).filter(n => /^run-/.test(n)).sort(); } catch { continue; }
        for (const name of names) {
          const full = join(laneDir, name);
          if (!existsSync(join(full, 'dataset.jsonl')) || !existsSync(join(full, 'selfplay.meta.json'))) continue;
          const rel = `${dn}/${name}`;
          try { out.push({ rel, full, lane: lanes, name, mtime: statSync(full).mtimeMs }); } catch {}
        }
      }
    } catch {}
    return out.sort((a, b) => a.mtime - b.mtime || a.rel.localeCompare(b.rel));
  }
  // Old worker directories have fusion-progress.json but no processed-runs.json.
  // Treat pre-existing runs as historical so an upgrade does not re-label them.
  if (!existsSync(processedPath)) {
    if (existsSync(progressPath)) for (const r of scanRuns()) processed.add(r.rel);
    persistProcessed();
  }
  function pendingRuns() { return scanRuns().filter(r => !processed.has(r.rel)); }
  function markProcessed(runs) { for (const r of runs) processed.add(r.rel || r); persistProcessed(); }

  // ------------------------------------------------------------------ lane burst
  let liveChildren = [];
  let overlapChildren = [];
  // Keep self-play lanes busy during the (otherwise CPU-quiet) GPU cycle so total
  // CPU utilisation stays near the requested target instead of collapsing.
  function startOverlapLanes() {
    if (overlapChildren.length) return;
    const secs = Math.max(5, Math.round((end - Date.now()) / 1000));
    const bgCount = Math.min(32, lanes * 2);
    for (let k = 0; k < bgCount; ++k) {
      try {
        const c = spawn(process.execPath, [scriptPath, '--child-lane', '--lane-id', String(k), '--minutes', (secs / 60).toFixed(5),
          '--engine', engine, '--dir', join(dir, 'bg-lane' + k), '--status', join(dir, 'bg-lane' + k + '.json'),
          '--net', activeNet, '--cpu', String(cpu)], { stdio: 'ignore', windowsHide: true });
        overlapChildren.push(c);
      } catch {}
    }
  }
  function stopOverlapLanes() {
    for (const c of overlapChildren) { try { c.kill(); } catch {} }
    overlapChildren = [];
  }
  async function runLaneBatch(seconds) {
    publish({ phase: 'selfplay', jobs: { ...statusData.jobs, tritium: { state: 'selfplay', lanes, batchSec: seconds } }, gpuCycle: gpuCycleOn ? 'idle' : 'disabled' });
    let running = lanes;
    const errors = [];
    liveChildren = [];
    for (let k = 0; k < lanes; ++k) {
      const c = spawn(process.execPath, [scriptPath, '--child-lane', '--lane-id', String(k), '--minutes', (seconds / 60).toFixed(5),
        '--engine', engine, '--dir', join(dir, 'lane' + k), '--status', join(dir, 'lane' + k + '.json'), '--net', activeNet,
        '--cpu', String(cpu)], { stdio: 'ignore', windowsHide: true });
      liveChildren.push(c);
      let settled = false;
      const done = () => { if (settled) return; settled = true; running--; };
      c.on('close', (code, signal) => { done(); if (code !== 0 && code !== null) errors.push({ lane: k, code, signal }); });
      c.on('error', err => { done(); errors.push({ lane: k, error: String(err.message || err) }); });
    }
    let lastProgressWrite = 0;
    while (running > 0) {
      await sleep(250);
      refreshLaneTelemetry();
      const snap = laneSnapshots();
      publish({ phase: 'selfplay', lanesActive: running, jobs: { ...statusData.jobs, tritium: { state: 'selfplay', lanes, activeLanes: running, batchSec: seconds } } });
      if (Date.now() - lastProgressWrite > 1500) { lastProgressWrite = Date.now(); persistProgress(); }
    }
    refreshLaneTelemetry();
    persistProgress();
    liveChildren = [];
    publish({ phase: 'selfplay-burst-complete', lanesActive: 0, lastLaneErrors: errors.length ? errors : null,
      jobs: { ...statusData.jobs, tritium: { state: errors.length ? 'lane-errors' : 'burst-complete', lanes } } });
    return errors;
  }

  // ------------------------------------------------------------------- gpu cycle
  async function processCycle(runs) {
    const runsFile = join(dir, 'pending-runs.json');
    writeJsonAtomic(runsFile, runs.map(r => r.full));
    const livePath = cycleStatusPath; rmSync(livePath, { force: true });
    rmSync(join(cycleDir, 'cycle-report.json'), { force: true });
    const meta = hpChoose(cycleDir, { epochs: cycleEpochs, lr: cycleLr });
    const args = [join(scriptDir, 'fusion_cycle.mjs'), '--runs-file', runsFile, '--engine', engine, '--python', python,
      '--net', activeNet, '--outdir', cycleDir, '--state-dir', stateDir, '--base-net', baseNet,
      '--depth', String(cycleDepth), '--epochs', String(meta.epochs), '--lr', String(meta.lr), '--label-limit', String(labelLimit),
      '--train-seed', String(trainSeed), '--seed', String(matchSeed), '--val-games', String(valGames),
      '--val-movetime', String(valMovetime), '--val-max-plies', String(valMaxPlies), '--status', livePath,
      '--device', arg('device', 'auto')];
    if (arg('vram-fraction', '')) args.push('--vram-fraction', arg('vram-fraction', ''));
    publish({ phase: 'gpu-cycle', gpuCycle: 'running', cycle: { stage: 'starting', runs: runs.map(r => r.rel) },
      jobs: { ...statusData.jobs, tritium: { state: 'gpu-cycle', stage: 'starting', pendingRuns: runs.length } } });
    const cycleT0 = Date.now();
    startOverlapLanes();
    const result = await new Promise(resolve => {
      const c = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      liveChildren = [c];
      let tail = '';
      c.stdout.on('data', d => { tail = (tail + d.toString()).slice(-32000); });
      c.stderr.on('data', d => { tail = (tail + d.toString()).slice(-32000); });
      let alive = true;
      const timer = setInterval(() => {
        if (!alive) return;
        const cs = readJson(livePath, null);
        if (cs && cs.state === 'running') {
          const merged = { ...(statusData.trainer || {}), ...(cs.backend ? { backend: cs.backend } : {}),
            ...(cs.trainLoss != null ? { trainLoss: cs.trainLoss } : {}), ...(cs.valLoss != null ? { valLoss: cs.valLoss } : {}),
            ...(cs.rowsPerSec != null ? { rowsPerSec: cs.rowsPerSec } : {}), ...(cs.epoch != null ? { epoch: cs.epoch } : {}),
            ...(cs.checkpoint ? { checkpoint: cs.checkpoint } : {}) };
          publish({ phase: 'gpu-cycle', gpuCycle: 'running', cycle: { stage: cs.stage, elapsedSec: cs.elapsedSec,
            newRows: cs.newRows, newTrainRows: cs.newTrainRows, counts: cs.counts,
            trainLoss: cs.trainLoss ?? null, valLoss: cs.valLoss ?? null, epoch: cs.epoch ?? null, backend: cs.backend ?? null },
            backend: cs.backend || statusData.backend, trainer: merged,
            jobs: { ...statusData.jobs, tritium: { state: 'gpu-cycle', stage: cs.stage, pendingRuns: runs.length } } });
        }
      }, 300);
      c.on('error', err => { if (!alive) return; alive = false; clearInterval(timer); resolve({ code: -1, tail: String(err.message || err) }); });
      c.on('close', (code, signal) => { if (!alive) return; alive = false; clearInterval(timer); resolve({ code, signal, tail }); });
    });
    stopOverlapLanes();
    liveChildren = [];
    try { appendFileSync(join(cycleDir, 'cycle-worker.log'), `\n=== ${new Date().toISOString()} runs=${runs.length} code=${result.code} wallMs=${Date.now() - cycleT0} ===\n${result.tail}\n`); } catch {}
    const report = readJson(join(cycleDir, 'cycle-report.json'), null);
    if (result.code === 0 && report && report.decision !== 'error') {
      cycles++;
      const summary = { at: report.at, decision: report.decision, counts: report.counts || null,
        validation: selectValidation(report.validation), durationSec: report.durationSec, wallMs: Date.now() - cycleT0,
        runs: runs.map(r => r.rel), skippedReason: report.reason || null,
        methods: report.methods ? { curriculumLearning: report.methods.curriculumLearning?.enabled ?? false,
          auxiliaryWdlObjective: report.methods.auxiliaryWdlObjective?.enabled ?? false,
          adaptiveLossWeighting: report.methods.adaptiveLossWeighting?.enabled ?? false,
          adaptiveLearningRate: report.methods.adaptiveLearningRate?.enabled ?? false,
          amp: report.methods.mixedPrecision || 'off' } : null };
      const reg = readJson(join(stateDir, 'registry.json'), registry);
      registry = reg || registry;
      publish({ phase: report.decision === 'promoted' ? 'promoted' : report.decision === 'rejected' ? 'candidate-rejected' : 'cycle-complete',
        gpuCycle: report.decision === 'skipped' ? 'idle' : 'done', gpuLoss: report.trainer?.trainLoss ?? statusData.gpuLoss,
        cycle: null, lastCycle: summary, lastValidation: selectValidation(report.validation),
        trainer: report.trainer ? selectTrainer(report.trainer) : statusData.trainer,
        backend: report.trainer?.backend || statusData.backend,
        dataset: report.counts || statusData.dataset,
        trainingMethods: report.methods || statusData.trainingMethods,
        lastCheckpoint: report.checkpoint || statusData.lastCheckpoint,
        jobs: { ...statusData.jobs, tritium: { state: 'cycle-complete', decision: report.decision, championId: registry?.championId || null } },
        model: { championId: registry?.championId || null, activeNet } });
      persistProgress();
      try { hpRecord(cycleDir, { accepted: report.validation?.accepted, decision: report.validation?.decision || report.decision,
        score: report.validation?.score, elo: report.validation?.elo, trainLoss: report.trainer?.trainLoss,
        valLoss: report.trainer?.valLoss, durationSec: report.durationSec }); } catch {}
      const sp = runFusionSync('push');
      if (sp) publish({ sync: { ...(statusData.sync || {}), enabled: true, lastPush: sp } });
      return { ok: true, report };
    }
    const error = report?.error || result.tail.slice(-800) || `cycle exited ${result.code}`;
    publish({ phase: 'cycle-error', gpuCycle: 'error', cycle: null, lastError: error,
      lastCycle: { at: new Date().toISOString(), decision: 'error', error, runs: runs.map(r => r.rel) },
      jobs: { ...statusData.jobs, tritium: { state: 'cycle-error', error } } });
    return { ok: false, report, error };
  }

  // ----------------------------------------------------- Deuterium / Xenon jobs
  // Both are lightweight JS pipelines that can run concurrently with a
  // Tritium self-play burst. The shared jobcap limits the aggregate CPU.
  const backgroundJobs = new Map();
  const jobPaths = {
    deuterium: { script: join(scriptDir, 'deuterium_pipeline.mjs'), model: join(stateDir, 'deuterium-model.json'), report: join(cycleDir, 'deuterium-report.json') },
    xenon: { script: join(scriptDir, 'xenon_pipeline.mjs'), model: join(stateDir, 'xenon-policy.json'), report: join(cycleDir, 'xenon-report.json') }
  };
  const sha256Of = path => { try { return createHash('sha256').update(readFileSync(path)).digest('hex'); } catch { return null; } };
  function deuteriumSummary(cached = false) {
    const pkg = readJson(jobPaths.deuterium.model, null), rep = readJson(jobPaths.deuterium.report, null);
    if (!pkg || !rep) return null;
    const val = pkg.validation && pkg.validation[pkg.validation.primary] || {};
    return { state: cached ? 'completed-cached' : 'completed', backend: 'javascript-gbdt', model: jobPaths.deuterium.model,
      report: jobPaths.deuterium.report, modelVersion: pkg.version, modelSha256: rep.sha256 || sha256Of(jobPaths.deuterium.model),
      provenance: pkg.provenance?.kind || null, realRows: pkg.provenance?.realRows ?? null, simulatedRows: pkg.provenance?.simulatedRows ?? null,
      trainingMethods: pkg.training?.methods || null,
      validation: { primary: pkg.validation?.primary || null, rows: val.rows ?? null, accuracy: val.accuracy ?? null,
        logLoss: val.logLoss ?? null, macroF1: val.macroF1 ?? null, baseline: val.baseline || null }, elapsedMs: rep.elapsedMs ?? null, cached };
  }
  function xenonSummary(cached = false) {
    const model = readJson(jobPaths.xenon.model, null), rep = readJson(jobPaths.xenon.report, null);
    if (!model || !rep) return null;
    const h = rep.heldOut || {};
    return { state: cached ? 'completed-cached' : 'completed', backend: 'javascript-gbdt-policy', model: jobPaths.xenon.model,
      report: jobPaths.xenon.report, modelVersion: model.modelVersion || null, modelSha256: sha256Of(jobPaths.xenon.model),
      dataset: { positions: rep.dataset?.positionCount ?? null, decisions: rep.dataset?.decisionCount ?? null,
        trainDecisions: rep.dataset?.trainDecisions ?? null, heldOutDecisions: rep.dataset?.heldOutDecisions ?? null,
        positives: rep.labels?.labelCounts?.all?.shouldBurst ?? null },
      modelSpec: { trees: rep.model?.treesUsed ?? null, treeNodes: rep.model?.treeNodeCount ?? null },
      validation: { accuracy: h.accuracy ?? null, alwaysStopAccuracy: h.alwaysStopAccuracy ?? null,
        benefitAdvantageVsFixedBase: h.benefitAdvantageVsFixedBase ?? null,
        benefitAdvantageVsFixedDeep: h.benefitAdvantageVsFixedDeep ?? null,
        costSavedNodesVsFixedDeep: h.costSavedNodesVsFixedDeep ?? null,
        costSavedFractionVsFixedDeep: h.costSavedFractionVsFixedDeep ?? null,
        regretVsOracle: h.benefitRegretVsOracle ?? null, eloMeasured: false },
      cost: { searches: rep.cost?.mainSearchesPerformed ?? null, nodes: rep.cost?.totalNodesSearched ?? null,
        searchWallMs: rep.cost?.totalSearchWallMs ?? null, totalMs: rep.cost?.timingsMs?.total ?? null },
      trainingMethods: rep.trainingMethods || model.training?.trainingMethods || null,
      latencyUs: h.latency?.meanDecisionMicros ?? null, eloMeasured: false, cached };
  }
  function setJob(name, info) { statusData.jobs = { ...statusData.jobs, [name]: info }; }
  function finishBackground(name, job, code, error = '') {
    if (!job || job.finished) return; job.finished = true;
    let info;
    if (code === 0) info = name === 'deuterium' ? deuteriumSummary(false) : xenonSummary(false);
    if (!info) info = { state: 'error', error: error || job.tail.slice(-600) || `exit code ${code}`, exitCode: code };
    info = { ...info, elapsedMs: Date.now() - job.startedMs, startedAt: new Date(job.startedMs).toISOString() };
    setJob(name, info);
    try { appendFileSync(join(cycleDir, 'cycle-worker.log'), `\n=== ${new Date().toISOString()} ${name} background exit=${code} ms=${info.elapsedMs} ===\n${job.tail}\n`); } catch {}
    publish({});
  }
  function startBackground(name) {
    const p = jobPaths[name];
    if (arg(name, '1') === '0') { setJob(name, { state: 'disabled' }); return; }
    if (!existsSync(p.script)) { setJob(name, { state: 'not-configured', reason: basename(p.script) + ' missing' }); return; }
    const cached = name === 'deuterium' ? deuteriumSummary(true) : xenonSummary(true);
    const customMethods = name === 'deuterium' ? deuteriumMethodOptions : xenonMethodOptions;
    if (cached && !customMethods) {
      try {
        const fresh = statSync(p.model).mtimeMs >= statSync(p.script).mtimeMs && statSync(p.report).mtimeMs >= statSync(p.script).mtimeMs;
        if (fresh) { setJob(name, cached); return; }
      } catch {}
    }
    const args = name === 'deuterium'
      ? [p.script, '--out', p.model, '--report', p.report, '--quiet', '--class-weight', deuteriumClassWeight,
         '--label-smoothing', String(deuteriumLabelSmoothing), '--hard-example-gamma', String(deuteriumHardExampleGamma),
         '--subsample', String(deuteriumSubsample), '--feature-subsample', String(deuteriumFeatureSubsample)]
      : [p.script, '--out', p.model, '--report', p.report, '--engine', engine, '--quiet',
         '--burst-weight', String(xenonBurstWeight), '--hard-example-gamma', String(xenonHardExampleGamma)];
    const c = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const job = { name, child: c, startedMs: Date.now(), tail: '', finished: false };
    c.stdout.on('data', d => { job.tail = (job.tail + d.toString()).slice(-24000); });
    c.stderr.on('data', d => { job.tail = (job.tail + d.toString()).slice(-24000); });
    c.on('error', err => finishBackground(name, job, -1, String(err.message || err)));
    c.on('close', code => finishBackground(name, job, code));
    backgroundJobs.set(name, job);
    setJob(name, { state: 'running', startedAt: new Date(job.startedMs).toISOString() });
  }
  function stopBackgroundJobs() {
    for (const [name, job] of backgroundJobs) if (!job.finished) {
      job.finished = true;
      try { job.child.kill(); } catch {}
      setJob(name, { state: 'cancelled-time-limit' });
    }
  }

  // ---------------------------------------------------------------------- main
  const initialStatusPatch = { jobs: { ...statusData.jobs, tritium: { state: 'starting', lanes } }, model: { championId: registry.championId, activeNet } };
  publish(initialStatusPatch, true);
  startBackground('deuterium');
  startBackground('xenon');
  publish({});
  if (syncOn) {
    const sp = runFusionSync('pull');
    if (sp) {
      const rv = consumeIncomingTritium();
      const regNow = readJson(join(stateDir, 'registry.json'), null);
      publish({ sync: { ...(statusData.sync || {}), enabled: true, lastPull: sp, ...(rv ? { lastRemoteValidation: rv } : {}) },
        ...(regNow ? { model: { championId: regNow.championId || null, activeNet } } : {}) });
    }
  }
  persistProgress();

  try {
    if (!gpuCycleOn) {
      // Data-generation-only mode: one long self-play burst; no Python needed.
      const remaining = Math.max(0.05, (end - Date.now()) / 1000);
      await runLaneBatch(remaining);
      stopBackgroundJobs();
      persistProgress();
      publish({ state: 'completed', phase: 'completed', reason: gpuCycleOn ? 'time limit reached' : 'self-play data generation only (no python / GPU cycle disabled)',
        gpuCycle: gpuCycleOn ? 'idle' : 'disabled', lanesActive: 0,
        jobs: { ...statusData.jobs, tritium: { state: 'completed', lanes } } }, true);
      process.exit(0);
    }

    // Resource-aware loop: self-play burst -> GPU label/train/validate -> repeat.
    for (;;) {
      const pending = pendingRuns();
      if (pending.length) {
        if (end - Date.now() <= 2000) break;
        const result = await processCycle(pending);
        markProcessed(pending);
        persistProgress();
        if (Date.now() >= end) break;
        continue;
      }
      const rem = end - Date.now();
      if (rem < 800) break;
      let burstMs = Math.min(batchSec * 1000, rem);
      if (rem > 2000) {
        const reserve = Math.min(cycleReserveSec * 1000, rem - 1000);
        burstMs = Math.min(burstMs, Math.max(1000, rem - reserve));
      }
      await runLaneBatch(burstMs / 1000);
      const runCount = pendingRuns().length;
      publish({ phase: 'selfplay-burst-complete', pendingRuns: runCount });
      // If there is no time for a cycle, loop exits and pending runs remain on
      // disk for the next resumed session.
      if (Date.now() >= end - 2000 && pendingRuns().length) break;
    }
    refreshLaneTelemetry();
    const pendingAtEnd = pendingRuns().length;
    stopBackgroundJobs();
    persistProgress();
    publish({ state: 'completed', phase: 'completed', reason: 'time limit reached', lanesActive: 0, pendingRuns: pendingAtEnd,
      jobs: { ...statusData.jobs, tritium: { state: 'completed', lanes, championId: registry?.championId || null } } }, true);
    process.exit(0);
  } catch (e) {
    for (const c of liveChildren) { try { c.kill(); } catch {} }
    stopOverlapLanes();
    stopBackgroundJobs();
    persistProgress();
    publish({ state: 'error', phase: 'error', message: String(e && e.stack || e), lastError: String(e && e.message || e) }, true);
    process.exit(1);
  }
}
