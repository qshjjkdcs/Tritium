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
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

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
  const perRun = runs.map((runDir, idx) => ({ runDir, idx, rows: readJsonl(join(runDir, 'dataset.jsonl')).slice(0, limit) }));
  const totalCandidates = perRun.reduce((s, r) => s + r.rows.length, 0);
  const chosen = perRun.map(() => new Set());
  if (labelLimit > 0 && totalCandidates > labelLimit) {
    let flat = 0;
    for (const pr of perRun) {
      for (let j = 0; j < pr.rows.length; ++j, ++flat) {
        if (Math.floor((flat + 0.5) * labelLimit / totalCandidates) !== Math.floor((flat - 0.5) * labelLimit / totalCandidates)) chosen[pr.idx].add(j);
      }
    }
  }
  const newLabelled = [];
  for (const pr of perRun) {
    if (!pr.rows.length) continue;
    const sampleAll = labelLimit <= 0 || totalCandidates <= labelLimit;
    const inputRows = sampleAll ? pr.rows : pr.rows.filter((_, j) => chosen[pr.idx].has(j));
    if (!inputRows.length) continue;
    const inputPath = join(outdir, `new-run-input-${pr.idx}.jsonl`);
    const tmpLabelled = join(outdir, `new-run-labelled-${pr.idx}.jsonl`);
    writeFileSync(inputPath, inputRows.map(r => JSON.stringify(r)).join('\n') + '\n');
    const r1 = spawnSync(process.execPath, [join(here, 'fusion_label_search.mjs'), '--dataset', inputPath,
      '--meta', join(pr.runDir, 'selfplay.meta.json'), '--out', tmpLabelled, '--depth', String(depth), '--limit', String(inputRows.length),
      '--engine', engine, '--eval-file', net], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (r1.stdout) process.stdout.write(r1.stdout);
    if (r1.status !== 0) { console.error(r1.stderr || ''); throw new Error('label search exited ' + r1.status + ' for ' + basename(pr.runDir)); }
    newLabelled.push(...readJsonl(tmpLabelled));
  }
  emit({ stage: 'merging-store', newLabelledRows: newLabelled.length });
  const store = readJsonl(labelled);
  const seen = new Set(store.map(r => canonical(r.fen)));
  let newRows = 0, newTrain = 0, duplicates = 0;
  for (const row of newLabelled) {
    const key = canonical(row.fen);
    if (seen.has(key)) { duplicates++; continue; }
    seen.add(key);
    row.labelDepth = depth; row.labelNetSha256 = netSha;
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

  emit({ stage: 'training', ...counts, epochs: Number(epochs), lr: Number(lr) });
  const args = [join(here, 'fusion_torch_train.py'), '--data', labelled, '--net', net, '--epochs', String(epochs),
    '--lr', String(lr), '--out', candidate, '--save', ckpt, '--seed', String(trainSeed), '--device', arg('device', 'auto')];
  if (existsSync(ckpt)) args.push('--resume');
  const r2 = spawnSync(python, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  process.stdout.write(r2.stdout || ''); if (r2.stderr) process.stderr.write(r2.stderr);
  if (r2.status !== 0) throw new Error('torch trainer exited ' + r2.status + ': ' + (r2.stderr || '').slice(-400));
  const metrics = lastJsonPrefixed(r2.stdout, 'FUSION_METRICS ');
  if (!metrics) throw new Error('trainer did not emit FUSION_METRICS');
  report.trainer = metrics;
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
