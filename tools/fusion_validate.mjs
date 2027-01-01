// Fusion NNUE validator and promotion gate.
// Plays the current champion (engine A, runtime EvalFile=versioned champion artifact) against
// the freshly trained candidate (engine B, runtime EvalFile=candidate artifact) using
// colour-reversed UCI games, then applies the paired-bootstrap lower-bound gate.
// Only validated candidates are promoted; rejected/failed candidates never replace active.bin.
//
// Usage: node tools/fusion_validate.mjs --state-dir fusion-runs/nnue --base-net net89perm.bin \
//          --candidate fusion-runs/gpu-cycle/candidate.bin --engine ./Tritium.exe \
//          [--games 8] [--movetime 30] [--max-plies 100] [--seed 1] [--training-json path]
// Prints per-game lines and a final JSON object beginning with FUSION_VALIDATION.
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';
import { candidatePairScores, acceptance } from './promotion_gate.mjs';
import {
  NNUE_BYTES, ensureRegistry, promoteCandidate,
  registerCandidate, rejectCandidate, sha256File
} from './fusion_registry.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i >= 0 ? process.argv[i + 1] : d; };
const has = n => process.argv.includes('--' + n);

function intArg(n, d, min) {
  const raw = arg(n, String(d));
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min) throw new Error(`invalid --${n}: ${raw}`);
  return value;
}

function atomicJson(path, obj) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = path + '.' + process.pid + '.tmp';
  writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n');
  renameSync(tmp, path);
}

export function summarizeGate(gate, pairs, match) {
  return {
    accepted: !!gate.accepted, reason: gate.degenerate ? 'degenerate-bootstrap-sample' : gate.accepted ? 'lower-bound-above-zero' : 'lower-bound-not-above-zero',
    score: gate.score, elo: gate.elo, score95: gate.score95, elo95: gate.elo95, degenerate: gate.degenerate,
    plannedPairs: gate.plannedPairs, pairs: pairs.length,
    winsChampion: match.winsA, winsCandidate: match.winsB, draws: match.draws
  };
}

export function runValidation(opts) {
  const stateDir = resolve(opts.stateDir);
  const baseNet = resolve(opts.baseNet || 'net89perm.bin');
  const engine = resolve(opts.engine || './Tritium.exe');
  const candidatePath = resolve(opts.candidate);
  const games = opts.games ?? 8, movetime = opts.movetime ?? 30, maxPlies = opts.maxPlies ?? 100, seed = opts.seed ?? 1;
  if (!Number.isSafeInteger(games) || games < 4 || games % 2) throw new Error('validation --games must be an even integer >= 4');
  if (!Number.isInteger(movetime) || movetime < 1 || !Number.isInteger(maxPlies) || maxPlies < 1) throw new Error('invalid validation movetime/max-plies');
  if (!existsSync(engine)) throw new Error('engine missing: ' + engine);
  if (!existsSync(candidatePath)) throw new Error('candidate missing: ' + candidatePath);
  if (statSync(candidatePath).size !== NNUE_BYTES) throw new Error(`candidate must be ${NNUE_BYTES} bytes`);
  mkdirSync(join(stateDir, 'validations'), { recursive: true });
  ensureRegistry(stateDir, baseNet);
  let training = null;
  const trainingJson = opts.trainingJson || arg('training-json', '');
  if (trainingJson && existsSync(trainingJson)) {
    try { training = JSON.parse(readFileSync(trainingJson, 'utf8')); } catch (e) { training = { parseError: String(e.message) }; }
  }

  const { version, registry } = registerCandidate(stateDir, candidatePath, training ? { metrics: training } : null);
  const championId = registry.championId;
  const champion = registry.versions[championId];
  const championArtifact = join(stateDir, champion.file);
  const candidateId = version.id;
  const candidateArtifact = join(stateDir, version.file);
  const dir = join(stateDir, 'validations', candidateId);
  mkdirSync(dir, { recursive: true });
  const reportPath = opts.reportOut ? resolve(opts.reportOut) : join(stateDir, 'validations', candidateId + '.json');
  const report = {
    schema: 'fusion-validation-v1', candidateId, championId, at: new Date().toISOString(),
    candidateSha256: version.sha256, championSha256: champion.sha256,
    protocol: { engine, games, movetimeMs: movetime, maxPlies, seed, opening: 'startpos', colours: 'alternating, paired',
                bootstrapSamples: 10000, confidence: 0.95, rule: 'candidate paired-score Elo lower bound > 0' }
  };

  if (version.sha256 === champion.sha256) {
    Object.assign(report, { decision: 'rejected', reason: 'identical-to-champion', gate: null, pairs: [] });
    rejectCandidate(stateDir, candidateId, reportPath, null, 'identical-to-champion');
    atomicJson(reportPath, report);
    console.log('candidate matches current champion checksum; rejected without games');
    console.log('FUSION_VALIDATION ' + JSON.stringify(report));
    return report;
  }

  const matchPath = join(dir, 'match.json');
  const logPath = join(dir, 'match.log');
  const matchScript = join(here, 'uci_match.mjs');
  const args = [matchScript,
    '--engine-a', engine, '--engine-b', engine,
    '--engine-a-eval', championArtifact, '--engine-b-eval', candidateArtifact,
    '--games', String(games), '--movetime', String(movetime), '--max-plies', String(maxPlies),
    '--seed', String(seed), '--out', matchPath];
  const t0 = performance.now();
  const verifyArtifacts = () => {
    if (sha256File(championArtifact) !== champion.sha256 || sha256File(candidateArtifact) !== version.sha256) {
      throw new Error('validation artifact checksum mismatch');
    }
  };
  try {
    verifyArtifacts();
    const r = spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    const wall = Math.round(performance.now() - t0);
    writeFileSync(logPath, (r.stdout || '') + (r.stderr ? '\n[stderr]\n' + r.stderr : ''));
    if (r.stdout) process.stdout.write(r.stdout);
    if (r.stderr) process.stderr.write(r.stderr);
    if (r.error) throw r.error;
    if (r.status !== 0) throw new Error('match runner exited ' + r.status + ': ' + (r.stderr || '').slice(-300));
    if (!existsSync(matchPath)) throw new Error('match runner did not write ' + matchPath);
    verifyArtifacts();
    const match = JSON.parse(readFileSync(matchPath, 'utf8'));
    if (!Array.isArray(match.records) || match.records.length !== games) throw new Error('match record count mismatch');
    if (match.records.some(x => x.reason === 'ply-limit')) {
      // Adjudicated ply-limit games still have a result, but flag their count in telemetry.
      report.plyLimitDraws = match.records.filter(x => x.reason === 'ply-limit').length;
    }
    const pairs = candidatePairScores(match.records);
    const gate = acceptance(pairs);
    Object.assign(report, {
      wallMs: wall, gamesPlayed: games, match: { winsA: match.winsA, winsB: match.winsB, draws: match.draws,
        scoreA: match.scoreA, matchFile: matchPath },
      pairs, gate: summarizeGate(gate, pairs, match)
    });
    if (gate.accepted) {
      report.decision = 'promoted';
      promoteCandidate(stateDir, candidateId, reportPath, report.gate, { id: championId, sha256: champion.sha256 });
    } else {
      report.decision = 'rejected';
      rejectCandidate(stateDir, candidateId, reportPath, report.gate, report.gate.reason);
    }
  } catch (e) {
    report.decision = 'rejected';
    report.reason = 'validation-error';
    report.error = String(e && e.message || e);
    report.gate = null;
    report.wallMs = Math.round(performance.now() - t0);
    try { rejectCandidate(stateDir, candidateId, reportPath, null, report.error); } catch {}
    atomicJson(reportPath, report);
    console.error('Fusion validation failed:', report.error);
    console.log('FUSION_VALIDATION ' + JSON.stringify(report));
    const err = new Error(report.error); err.report = report; throw err;
  }
  atomicJson(reportPath, report);
  console.log('FUSION_VALIDATION ' + JSON.stringify(report));
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const stateDir = arg('state-dir', '');
    if (!stateDir) throw new Error('--state-dir required');
    const report = runValidation({
      stateDir, baseNet: arg('base-net', 'net89perm.bin'), engine: arg('engine', './Tritium.exe'),
      candidate: arg('candidate', ''), games: intArg('games', 8, 4), movetime: intArg('movetime', 30, 1),
      maxPlies: intArg('max-plies', 100, 1), seed: intArg('seed', 1, 0),
      trainingJson: arg('training-json', ''), reportOut: arg('report-out', '')
    });
    process.exitCode = 0;
  } catch (e) {
    console.error(e && e.message || e);
    process.exitCode = 1;
  }
}
