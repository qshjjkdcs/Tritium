// Fusion Tritium cycle v2:
// new self-play run -> cached/cumulative position store -> searchCp labels ->
// CUDA (or CPU fallback) incremental NNUE training with validation loss ->
// checkpoint + candidate reload check -> real engine champion-vs-candidate
// validation -> promotion/rejection in the immutable NNUE registry.
//
// Usage: node tools/fusion_cycle.mjs --run <selfplayRunDir> --engine <Tritium.exe>
//   --python <python.exe> --net <active.bin> --outdir <fusion-runs/gpu-cycle>
//   --state-dir <fusion-runs/nnue> [--depth 5] [--epochs 1] [--lr 0.001]
//   [--val-games 8] [--val-movetime 30] [--val-max-plies 100] [--seed 1] [--no-validate]
//   [--status <live-status.json>]
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  computeSampleWeights, nextLearningRate, nextTaskLossWeights, trainingMethodSummary,
  TRAINING_METHOD_DEFAULTS,
} from './fusion_training_methods.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i >= 0 ? process.argv[i + 1] : d; };
const runs = [];
for (let i = 0; i < process.argv.length - 1; ++i) if (process.argv[i] === '--run') runs.push(resolve(process.argv[i + 1]));
const runsFile = arg('runs-file', '');
if (runsFile) {
  const extra = JSON.parse(readFileSync(resolve(runsFile), 'utf8'));
  if (!Array.isArray(extra)) throw new Error('--runs-file must contain a JSON array');
  for (const r of extra) runs.push(resolve(r));
}
const engine = resolve(arg('engine', './Tritium.exe'));
const python = arg('python', 'python');
const net = resolve(arg('net', 'net89perm.bin'));
const outdir = resolve(arg('outdir', 'fusion-cycle'));
const stateDir = arg('state-dir', '') ? resolve(arg('state-dir', '')) : '';
const depth = Number(arg('depth', '5'));
const epochs = arg('epochs', '1');
const lr = arg('lr', '0.001');
const lrSchedule = arg('lr-schedule', 'warmup-cosine');
const lrWarmupSteps = Number(arg('lr-warmup-steps', String(TRAINING_METHOD_DEFAULTS.lrWarmupSteps)));
const lrTotalSteps = Number(arg('lr-total-steps', String(TRAINING_METHOD_DEFAULTS.lrTotalSteps)));
const lrMinFraction = Number(arg('lr-min-fraction', String(TRAINING_METHOD_DEFAULTS.lrMinFraction)));
const curriculumFocus = JSON.parse(arg('curriculum-focus', JSON.stringify(TRAINING_METHOD_DEFAULTS.curriculumFocus)));
const curriculumFloor = Number(arg('curriculum-floor', String(TRAINING_METHOD_DEFAULTS.curriculumFloor)));
const priorityAlpha = Number(arg('priority-alpha', String(TRAINING_METHOD_DEFAULTS.priorityAlpha)));
const priorityBeta = Number(arg('priority-beta', String(TRAINING_METHOD_DEFAULTS.priorityBeta)));
const priorityUniformFraction = Number(arg('priority-uniform-fraction', String(TRAINING_METHOD_DEFAULTS.priorityUniformFraction)));
const ampArg = arg('amp', TRAINING_METHOD_DEFAULTS.amp);
const limit = Number(arg('limit', '100000'));
const labelLimit = Number(arg('label-limit', '0'));
const trainSeed = Number(arg('train-seed', arg('seed', '20261221')));
const matchSeed = Number(arg('seed', '1'));
const validate = !!stateDir && !process.argv.includes('--no-validate');
const valGames = Number(arg('val-games', '8'));
const valMovetime = Number(arg('val-movetime', '30'));
const valMaxPlies = Number(arg('val-max-plies', '100'));
const statusPath = arg('status', '') ? resolve(arg('status', '')) : '';
const startedAt = Date.now();
mkdirSync(outdir, { recursive: true });
if (!runs.length) { console.error('need --run <selfplay run dir> or --runs-file <json>'); process.exit(2); }

const writeJsonAtomic = (path, obj) => {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = path + '.' + process.pid + '.tmp';
  writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n');
  renameSync(tmp, path);
};
let live = { schema: 'fusion-cycle-status-v1', state: 'running', stage: 'starting', outdir, runs: runs.map(r => basename(r)), startedAt: new Date().toISOString() };
const emit = patch => {
  Object.assign(live, patch, { updatedAt: new Date().toISOString(), elapsedSec: Math.round((Date.now() - startedAt) / 100) / 10 });
  if (statusPath) { try { writeJsonAtomic(statusPath, live); } catch {} }
};
const sha256 = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const canonical = fen => fen.trim().split(/\s+/).slice(0, 4).join(' ');
const readJsonl = path => existsSync(path) ? readFileSync(path, 'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse) : [];
const readJsonFile = (path, fallback) => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return fallback; } };
const lastJsonPrefixed = (text, prefix) => {
  let out = null;
  for (const line of (text || '').split(/\r?\n/)) if (line.startsWith(prefix)) {
    try { out = JSON.parse(line.slice(prefix.length)); } catch {}
  }
  return out;
};
const finish = (report, code = 0) => {
  report.at = new Date().toISOString();
  report.durationSec = Math.round((Date.now() - startedAt) / 100) / 10;
  writeJsonAtomic(join(outdir, 'cycle-report.json'), report);
  mkdirSync(join(outdir, 'reports'), { recursive: true });
  const archived = join(outdir, 'reports', `cycle-${Date.now()}.json`);
  writeJsonAtomic(archived, report);
  try { appendFileSync(join(outdir, 'cycle-history.jsonl'), JSON.stringify({ at: report.at, runs: report.runs || runs.map(r => basename(r)), decision: report.decision || 'skipped', newRows: report.counts?.newRows || 0, trainRows: report.counts?.trainRows || 0, valRows: report.counts?.valRows || 0, trainLoss: report.trainer?.trainLoss ?? null, valLoss: report.trainer?.valLoss ?? null, validation: report.validation ? { decision: report.validation.decision, accepted: report.validation.gate?.accepted ?? null } : null, durationSec: report.durationSec }) + '\n'); } catch {}
  emit({ state: report.error ? 'error' : 'completed', stage: report.decision || report.reason || 'done', trainLoss: report.trainer?.trainLoss ?? null, valLoss: report.trainer?.valLoss ?? null, validation: report.validation ? { decision: report.validation.decision, candidateId: report.validation.candidateId, accepted: report.validation.gate?.accepted ?? null } : null, finishedAt: report.at });
  console.log(JSON.stringify(report));
  process.exit(code);
};

try {
  emit({ stage: 'labelling', depth, net });
  if (!existsSync(net)) throw new Error('net missing: ' + net);
  const netSha = sha256(net);
  const labelled = join(outdir, 'labelled.jsonl');
  const train = join(outdir, 'train.jsonl');
  const val = join(outdir, 'val.jsonl');
  const ckpt = join(outdir, 'trainer.pt');
  const candidate = join(outdir, 'candidate.bin');
  // Label new positions, optionally with a per-cycle budget. Sampling is
  // deterministic and spread evenly across all new runs (and therefore their
  // train/val/test splits), so one long game cannot consume the whole budget.
  // Select unseen positions before invoking search. Preserve each source
  // game's side-relative outcome when combining games in one UCI session.
  const store = readJsonl(labelled);
  const seen = new Set(store.map(r => canonical(r.fen)));
  const candidates = [];
  const unique = new Set();
  for (const runDir of runs) {
    const meta = JSON.parse(readFileSync(join(runDir, 'selfplay.meta.json'), 'utf8'));
    const result = Array.isArray(meta) ? meta[0]?.result : meta.result;
    const score = result === '1-0' ? 1 : result === '0-1' ? 0 : 0.5;
    for (const row of readJsonl(join(runDir, 'dataset.jsonl')).slice(0, limit)) {
      const key = canonical(row.fen);
      if (seen.has(key) || unique.has(key)) continue;
      unique.add(key);
      row.target = row.side === 'w' ? score : 1 - score;
      candidates.push(row);
    }
  }
  const inputRows = labelLimit > 0 && candidates.length > labelLimit
    ? Array.from({ length: labelLimit }, (_, i) => candidates[Math.floor((i + 0.5) * candidates.length / labelLimit)])
    : candidates;
  const newLabelled = [];
  if (inputRows.length) {
    const input = join(outdir, 'new-run-input.jsonl');
    // A previous cycle may have stopped after labeling but before merging.
    // Keep its diagnostic output separate from this batch.
    const scratch = mkdtempSync(join(outdir, 'labels-'));
    const output = join(scratch, 'labelled.jsonl');
    writeFileSync(input, inputRows.map(r => JSON.stringify(r)).join('\n') + '\n');
    const r = spawnSync(process.execPath, [join(here, 'fusion_label_search.mjs'), '--dataset', input,
      '--out', output, '--depth', String(depth), '--limit', String(inputRows.length),
      '--engine', engine, '--eval-file', net], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error('label search failed: ' + (r.stderr || r.error || r.status));
    if (!existsSync(output)) writeFileSync(output, '');
    const batch = readJsonl(output);
    const submitted = new Set(inputRows.map(row => row.fen));
    const engineSha = sha256(engine);
    for (const row of batch) {
      if (!submitted.delete(row.fen) || row.labelDepth !== depth ||
          row.labelNetSha256 !== netSha || row.labelEngineSha256 !== engineSha ||
          !Number.isSafeInteger(row.searchCp)) throw new Error('label batch provenance mismatch');
    }
    renameSync(output, join(outdir, 'new-run-labelled.jsonl'));
    rmdirSync(scratch);
    newLabelled.push(...batch);
  }
  emit({ stage: 'merging-store', newLabelledRows: newLabelled.length });
  let newRows = 0, newTrain = 0, duplicates = 0;
  for (const row of newLabelled) {
    const key = canonical(row.fen);
    if (seen.has(key)) { duplicates++; continue; }
    seen.add(key);
    store.push(row); newRows++; if (row.split === 'train') newTrain++;
  }
  const writeJsonl = (path, rows) => { const tmp = path + '.' + process.pid + '.tmp'; writeFileSync(tmp, rows.map(r => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : '')); renameSync(tmp, path); };
  writeJsonl(labelled, store);
  const tr = store.filter(r => r.split === 'train'), va = store.filter(r => r.split === 'val'), te = store.filter(r => r.split === 'test');
  writeJsonl(train, tr); writeJsonl(val, va);
  const counts = { labelledRows: store.length, newLabelledRows: newLabelled.length, newRows, newTrainRows: newTrain,
    duplicates, trainRows: tr.length, valRows: va.length, testRows: te.length };
  const report = {
    schema: 'fusion-cycle-v2', cycle: 'tritium-selfplay->label->torch->reload-check->engine-validation',
    run: runs.length === 1 ? basename(runs[0]) : runs.map(r => basename(r)).join(','), runs: runs.map(r => basename(r)),
    rows: store.length, trainRows: tr.length, valRows: va.length, depth, labelLimit,
    epochs: Number(epochs), lr: Number(lr), counts, net: { path: net, sha256: netSha },
    candidate: null, checkpoint: ckpt, decision: 'skipped', validation: null, trainer: null, reload: null
  };
  if (!newRows) { report.reason = 'no new labelled rows'; emit({ stage: 'skipped', ...counts }); finish(report, 0); }
  if (!newTrain) { report.reason = 'no new train-split rows'; emit({ stage: 'skipped', ...counts }); finish(report, 0); }

  // LLM-inspired training methods are composed from the existing helpers:
  // curriculum weights + prioritized replay from previous-cycle errors,
  // auxiliary WDL target, adaptive task-loss weights and warmup+cosine LR.
  const previousTrain = readJsonFile(join(outdir, 'last-train.json'), null);
  const nextStep = Number(previousTrain?.epoch) || 0;
  const baseLr = Number(lr);
  const effectiveLr = lrSchedule === 'fixed' ? baseLr : nextLearningRate(nextStep, {
    baseLr, warmupSteps: lrWarmupSteps, totalSteps: lrTotalSteps, minLrFraction: lrMinFraction,
  });
  const lossWeightsPath = join(outdir, 'loss-weights.json');
  const weightsFromArgs = process.argv.includes('--wdl-weight') || process.argv.includes('--eval-weight');
  const fallbackTaskWeights = { eval: Number(arg('eval-weight', String(TRAINING_METHOD_DEFAULTS.evalWeight))), wdl: Number(arg('wdl-weight', String(TRAINING_METHOD_DEFAULTS.wdlWeight))) };
  const savedLossFile = weightsFromArgs ? null : readJsonFile(lossWeightsPath, null);
  const savedTaskWeights = savedLossFile && savedLossFile.next && typeof savedLossFile.next === 'object' ? savedLossFile.next
    : savedLossFile && savedLossFile.used && typeof savedLossFile.used === 'object' ? savedLossFile.used : savedLossFile;
  let taskWeights = savedTaskWeights && savedTaskWeights.eval !== undefined && savedTaskWeights.wdl !== undefined
    ? savedTaskWeights : fallbackTaskWeights;
  taskWeights = { eval: Math.max(0, Number(taskWeights.eval) || 0), wdl: Math.max(0, Number(taskWeights.wdl) || 0) };
  const weightInfo = computeSampleWeights(tr, { focus: curriculumFocus, floor: curriculumFloor,
    alpha: priorityAlpha, beta: priorityBeta, uniformFraction: priorityUniformFraction });
  tr.forEach((r, i) => { r.sampleWeight = weightInfo.weights[i]; });
  writeJsonl(labelled, store); writeJsonl(train, tr); writeJsonl(val, va);
  const weightValues = weightInfo.weights;
  const weightSummary = {
    meanWeight: weightValues.reduce((a, b) => a + b, 0) / weightValues.length,
    minWeight: Math.min(...weightValues), maxWeight: Math.max(...weightValues),
    phaseCounts: weightInfo.phaseCounts, phaseWeights: weightInfo.phaseWeights,
    hardRows: weightInfo.hardRows, rowsWithStoredError: weightInfo.rowsWithStoredError,
    defaultPriority: weightInfo.defaultPriority,
  };
  report.lrBase = baseLr; report.lr = effectiveLr; report.lrSchedule = lrSchedule;
  report.lrStep = nextStep; report.taskLossWeights = taskWeights;
  report.methods = trainingMethodSummary({ amp: ampArg, focus: curriculumFocus });
  report.methods.weightedObjective = weightSummary;
  emit({ stage: 'training', ...counts, epochs: Number(epochs), lr: effectiveLr, lrBase: baseLr,
         taskLossWeights: taskWeights, hardRows: weightInfo.hardRows });
  const errorsPath = join(outdir, 'last-errors.json');
  const args = [join(here, 'fusion_torch_train.py'), '--data', labelled, '--net', net, '--epochs', String(epochs),
    '--lr', String(effectiveLr), '--out', candidate, '--save', ckpt, '--checkpoint-every', '25', '--seed', String(trainSeed),
    '--device', arg('device', 'auto'), '--eval-weight', String(taskWeights.eval), '--wdl-weight', String(taskWeights.wdl),
    '--amp', ampArg, '--errors-out', errorsPath];
  if (arg('cuda-graph', '0') === '1') args.push('--cuda-graph');
  if (arg('vram-fraction', '')) args.push('--vram-fraction', arg('vram-fraction', ''));
  // Each candidate starts from the active champion. Reusing trainer.pt across
  // rejected candidates resumed to thousands of epochs and overfit (train
  // loss ~0.45 vs val loss ~0.94); the trainer now selects its best validation
  // epoch and early-stops instead.
  const r2 = spawnSync(python, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  process.stdout.write(r2.stdout || ''); if (r2.stderr) process.stderr.write(r2.stderr);
  if (r2.status !== 0) throw new Error('torch trainer exited ' + r2.status + ': ' + (r2.stderr || '').slice(-400));
  const metrics = lastJsonPrefixed(r2.stdout, 'FUSION_METRICS ');
  if (!metrics) throw new Error('trainer did not emit FUSION_METRICS');
  report.trainer = metrics;
  report.methods.mixedPrecision = metrics.amp;
  report.methods.trainerObjective = {
    evalWeight: metrics.evalWeight, wdlWeight: metrics.wdlWeight,
    trainMse: metrics.trainMse, trainWdl: metrics.trainWdl, valMse: metrics.valMse, valWdl: metrics.valWdl,
    effectiveLr: metrics.lr, amp: metrics.amp, precomputedSparseIndices: metrics.precomputedSparseIndices,
    wdlRows: metrics.weightedObjective?.wdlRows ?? null,
  };
  // Per-row errors from this cycle become next cycle's hard-example priorities.
  const errorDoc = readJsonFile(errorsPath, null);
  let feedbackRows = 0;
  if (errorDoc && errorDoc.errors) {
    for (const row of tr) {
      const e = errorDoc.errors[canonical(row.fen)];
      if (Number.isFinite(e)) { row.lastAbsError = e; feedbackRows++; }
    }
    report.hardExampleFeedbackRows = feedbackRows;
    writeJsonl(labelled, store); writeJsonl(train, tr);
  }
  // Adaptive task loss weights take effect on the next cycle; val metrics
  // are raw unweighted MSE/BCE so they remain comparable across schedules.
  let nextTaskWeights = taskWeights;
  if (taskWeights.wdl > 0 && Number.isFinite(metrics.valMse) && Number.isFinite(metrics.valWdl)) {
    nextTaskWeights = nextTaskLossWeights(taskWeights, { mse: metrics.valMse, wdl: metrics.valWdl }, {
      min: Number(arg('wdl-weight-min', '0.025')), max: Number(arg('wdl-weight-max', '2')),
      rate: Number(arg('adaptive-weight-rate', '0.1')), margin: Number(arg('adaptive-weight-margin', '0.05')),
    });
  }
  report.nextTaskLossWeights = nextTaskWeights;
  writeJsonAtomic(lossWeightsPath, { schema: 'fusion-loss-weights-v1', at: new Date().toISOString(),
    used: taskWeights, next: nextTaskWeights,
    validation: Number.isFinite(metrics.valMse) && Number.isFinite(metrics.valWdl) ? { valMse: metrics.valMse, valWdl: metrics.valWdl } : null,
    method: 'adaptive_loss_weights.mjs' });
  writeJsonAtomic(join(outdir, 'last-train.json'), metrics);
  report.candidate = candidate;
  emit({ stage: 'reload-check', ...counts, backend: metrics.backend, trainLoss: metrics.trainLoss, valLoss: metrics.valLoss,
         rowsPerSec: metrics.rowsPerSec, epoch: metrics.epoch, checkpoint: ckpt });

  const r3 = spawnSync(python, [join(here, 'fusion_verify_candidate.py'), net, candidate, labelled, '64'], { encoding: 'utf8' });
  if (r3.status !== 0) throw new Error('candidate reload check failed: ' + (r3.stderr || '').slice(-400));
  report.reload = JSON.parse((r3.stdout || '').trim().split(/\r?\n/).pop());
  emit({ stage: validate ? 'engine-validation' : 'trained', ...counts, reload: report.reload });

  if (validate) {
    const validateScript = join(here, 'fusion_validate.mjs');
    const vargs = [validateScript, '--state-dir', stateDir, '--base-net', arg('base-net', 'net89perm.bin'),
      '--candidate', candidate, '--engine', engine, '--games', String(valGames), '--movetime', String(valMovetime),
      '--max-plies', String(valMaxPlies), '--seed', String(matchSeed), '--training-json', join(outdir, 'last-train.json')];
    const r4 = spawnSync(process.execPath, vargs, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (r4.stdout) process.stdout.write(r4.stdout); if (r4.stderr) process.stderr.write(r4.stderr);
    const vrep = lastJsonPrefixed(r4.stdout, 'FUSION_VALIDATION ');
    if (!vrep) throw new Error('validator did not return a report: ' + (r4.stderr || '').slice(-400));
    report.validation = { schema: vrep.schema, candidateId: vrep.candidateId, championId: vrep.championId, decision: vrep.decision,
      gate: vrep.gate, gamesPlayed: vrep.gamesPlayed, wallMs: vrep.wallMs, candidateSha256: vrep.candidateSha256,
      championSha256: vrep.championSha256, reason: vrep.reason || null, error: vrep.error || null };
    report.decision = vrep.decision;
    if (vrep.decision === 'promoted') emit({ stage: 'promoted', ...counts, validation: report.validation });
    else emit({ stage: 'candidate-rejected', ...counts, validation: report.validation });
    finish(report, r4.status === 0 ? 0 : 1);
  }
  report.decision = 'trained-not-validated';
  emit({ stage: 'trained', ...counts });
  finish(report, 0);
} catch (e) {
  const msg = String(e && e.stack || e);
  console.error('Fusion cycle error:', msg);
  const report = { schema: 'fusion-cycle-v2', run: runs.map(r => basename(r)).join(','), runs: runs.map(r => basename(r)), error: msg, decision: 'error', counts: live };
  finish(report, 1);
}
