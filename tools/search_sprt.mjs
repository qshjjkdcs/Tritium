#!/usr/bin/env node
// Paired-game SPRT runner for Tritium search candidates.
//
// Engine A is the baseline/champion; engine B is the candidate being measured.
// Each pair uses one opening with colours reversed. The candidate's pair points
// (0, 0.5, 1, 1.5 or 2) feed the generalized pentanomial SPRT in bench_stats.
// Results are checkpointed after every pair and the output contains hashes and
// settings needed to reproduce the match. Use --max-pairs to bound screening.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import os from 'node:os';
import { playGame, playGameClock } from './uci_match.mjs';
import { openingFor } from './match_rules.mjs';
import { candidatePoints } from './promotion_gate.mjs';
import { sprtPentanomial } from './bench_stats.mjs';
import { bootstrap } from './paired_score.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCHEMA = 'tritium-search-sprt-v1';
const defaults = {
  baseline: null, candidate: null,
  openings: join(root, 'BENCHMARKS', 'clock_pilot', 'openings.json'),
  movetime: 50, maxPlies: 300, seed: 17, maxPairs: 50, minPairs: 4,
  threads: 1, hash: 64, overhead: 10,
  elo0: 0, elo1: 5, alpha: 0.05, beta: 0.05, pseudocount: 0.1,
  evalA: null, evalB: null, out: null, optionA: [], optionB: [],
  clockBase: null, clockInc: 0,
};

const sha256 = data => createHash('sha256').update(data).digest('hex');
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));

function parseArgs(argv) {
  const a = { ...defaults, optionA: [], optionB: [] };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--help') { a.help = true; continue; }
    if (!key.startsWith('--') || i + 1 >= argv.length) throw new Error('expected --option value: ' + key);
    const value = argv[++i];
    switch (key) {
      case '--baseline': a.baseline = value; break;
      case '--candidate': a.candidate = value; break;
      case '--openings': a.openings = value; break;
      case '--movetime': a.movetime = Number(value); break;
      case '--max-plies': a.maxPlies = Number(value); break;
      case '--seed': a.seed = Number(value); break;
      case '--max-pairs': a.maxPairs = Number(value); break;
      case '--min-pairs': a.minPairs = Number(value); break;
      case '--threads': a.threads = Number(value); break;
      case '--hash': a.hash = Number(value); break;
      case '--overhead': a.overhead = Number(value); break;
      case '--elo0': a.elo0 = Number(value); break;
      case '--elo1': a.elo1 = Number(value); break;
      case '--alpha': a.alpha = Number(value); break;
      case '--beta': a.beta = Number(value); break;
      case '--pseudocount': a.pseudocount = Number(value); break;
      case '--eval-a': a.evalA = value; break;
      case '--eval-b': a.evalB = value; break;
      case '--option-a': a.optionA.push(value); break;
      case '--option-b': a.optionB.push(value); break;
      case '--out': a.out = value; break;
      case '--clock-base': a.clockBase = Number(value); break;
      case '--clock-inc': a.clockInc = Number(value); break;
      default: throw new Error('unknown option ' + key);
    }
  }
  return a;
}

export function parseOverrides(values) {
  const out = {};
  for (const text of values) {
    const split = text.indexOf('=');
    if (split <= 0 || split === text.length - 1) throw new Error('expected option NAME=VALUE: ' + text);
    out[text.slice(0, split).trim()] = text.slice(split + 1).trim();
  }
  return out;
}

export function isClockMode(args) {
  return args.clockBase != null;
}

function validateArgs(a) {
  if (a.help) return;
  if (!a.baseline || !a.candidate) throw new Error('--baseline and --candidate are required');
  if (!a.out) throw new Error('--out is required');
  for (const [key, min] of [['movetime', 1], ['maxPlies', 1], ['seed', 0],
    ['maxPairs', 1], ['minPairs', 0], ['threads', 1], ['hash', 1], ['overhead', 0]]) {
    if (!Number.isSafeInteger(a[key]) || a[key] < min) throw new Error('invalid --' + key);
  }
  if (isClockMode(a)) {
    if (!Number.isSafeInteger(a.clockBase) || a.clockBase < 1) throw new Error('invalid --clock-base');
    if (!Number.isSafeInteger(a.clockInc) || a.clockInc < 0) throw new Error('invalid --clock-inc');
  }
  if (a.minPairs > a.maxPairs) throw new Error('--min-pairs cannot exceed --max-pairs');
  if (!(Number.isFinite(a.elo0) && Number.isFinite(a.elo1) && a.elo0 < a.elo1))
    throw new Error('expected elo0 < elo1');
  for (const p of [a.alpha, a.beta]) if (!(p > 0 && p < 0.5)) throw new Error('alpha/beta must be in (0, 0.5)');
  if (!(Number.isFinite(a.pseudocount) && a.pseudocount >= 0)) throw new Error('invalid pseudocount');
}

export function loadOpenings(path) {
  const text = readFileSync(path, 'utf8');
  let list;
  if (text.trimStart().startsWith('[')) {
    const raw = JSON.parse(text);
    if (!Array.isArray(raw)) throw new Error('openings JSON must be an array');
    list = raw.map(x => typeof x === 'string' ? x : x.opening ?? x.position ?? x.line);
  } else {
    list = text.split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#'));
  }
  if (!list.length || list.some(x => typeof x !== 'string' || !/^(startpos|fen )/.test(x)))
    throw new Error('openings must be startpos/fen strings');
  return list;
}

function fileInfo(path) {
  const absolute = resolve(path);
  const data = readFileSync(absolute);
  const stat = statSync(absolute);
  return { path: absolute, bytes: stat.size, mtimeMs: stat.mtimeMs, sha256: sha256(data) };
}

function writeAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = path + '.' + process.pid + '.tmp';
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n');
  renameSync(tmp, path);
}

export function summarizeSearchSprt(pairs, sprtConfig) {
  const pairScores = pairs.map((pair, i) => {
    const games = pair?.games;
    if (!Array.isArray(games) || games.length !== 2 ||
        typeof games[0]?.aIsWhite !== 'boolean' || games[1]?.aIsWhite !== !games[0].aIsWhite)
      throw new Error('expected two colour-reversed games at pair ' + i);
    return candidatePoints(games[0]) + candidatePoints(games[1]);
  });
  const sprt = sprtPentanomial(pairScores, sprtConfig);
  return { ...sprt, bootstrap: pairs.length >= 2 ? bootstrap(pairScores) : null };
}

// The experiment pin covers the schedule inputs, not the recorded pairs.
export function validateSchedule(pairs, openings, seed, maxPairs) {
  if (!Array.isArray(pairs) || pairs.length > maxPairs)
    throw new Error('invalid checkpoint pair count');
  for (const [i, pair] of pairs.entries()) {
    if (pair?.index !== i || pair.opening !== openingFor(openings, 2 * i, seed)
        || pair.games?.[0]?.aIsWhite !== (i % 2 === 0))
      throw new Error('checkpoint schedule mismatch at pair ' + i);
  }
}

export async function runSearchSprt(args, log = console.log) {
  validateArgs(args);
  const a = args;
  const openings = loadOpenings(a.openings);
  const engineA = fileInfo(a.baseline);
  const engineB = fileInfo(a.candidate);
  const evalA = a.evalA ? fileInfo(a.evalA) : null;
  const evalB = a.evalB ? fileInfo(a.evalB) : null;
  const optionsBase = {
    Threads: a.threads, Hash: a.hash, MultiPV: 1, HumanLike: false, Contempt: 0,
    ModularEval: false, 'Move Overhead': a.overhead,
  };
  const optionsA = { ...optionsBase, ...parseOverrides(a.optionA) };
  const optionsB = { ...optionsBase, ...parseOverrides(a.optionB) };
  if (evalA) optionsA.EvalFile = evalA.path;
  if (evalB) optionsB.EvalFile = evalB.path;
  const sprtConfig = { elo0: a.elo0, elo1: a.elo1, alpha: a.alpha, beta: a.beta, pseudocount: a.pseudocount };
  const pinSource = {
    baseline: engineA.sha256, candidate: engineB.sha256,
    evalA: evalA?.sha256 ?? null, evalB: evalB?.sha256 ?? null,
    optionsA, optionsB, movetime: a.movetime, maxPlies: a.maxPlies, seed: a.seed,
    openings: sha256(JSON.stringify(openings)), sprt: sprtConfig,
  };
  if (isClockMode(a))
    pinSource.clock = { baseMs: a.clockBase, incMs: a.clockInc };
  const pin = sha256(JSON.stringify(pinSource));
  const config = {
    schema: SCHEMA, baseline: engineA, candidate: engineB, evalA, evalB,
    optionsA, optionsB, movetime: a.movetime, maxPlies: a.maxPlies, seed: a.seed,
    openings: { path: resolve(a.openings), count: openings.length, sha256: pinSource.openings },
    sprt: sprtConfig, minPairs: a.minPairs, maxPairs: a.maxPairs,
    host: { platform: process.platform, arch: process.arch, cpus: os.cpus().length,
      cpu: os.cpus()[0]?.model ?? null, memoryBytes: os.totalmem(), node: process.version },
  };
  if (isClockMode(a))
    config.clock = { baseMs: a.clockBase, incMs: a.clockInc };

  let state;
  if (existsSync(a.out)) {
    state = readJson(a.out);
    if (state.schema !== SCHEMA || state.pin !== pin)
      throw new Error('existing --out does not match this experiment pin; choose a new file');
    validateSchedule(state.pairs, openings, a.seed, a.maxPairs);
  } else {
    state = { schema: SCHEMA, pin, createdAt: new Date().toISOString(), config, pairs: [] };
  }
  state.config = { ...state.config, minPairs: a.minPairs, maxPairs: a.maxPairs };

  let summary = summarizeSearchSprt(state.pairs, sprtConfig);
  log(`search_sprt: ${state.pairs.length} pair(s) loaded; LLR ${summary.llr.toFixed(3)} [${summary.lower.toFixed(3)}, ${summary.upper.toFixed(3)}] -> ${summary.decision}`);

  for (let p = state.pairs.length; p < a.maxPairs
    && (summary.decision === 'continue' || state.pairs.length < a.minPairs); p++) {
    const opening = openingFor(openings, 2 * p, a.seed);
    const firstAWhite = p % 2 === 0;
    const play = (aIsWhite) => isClockMode(a)
      ? playGameClock(a.baseline, a.candidate, opening,
          { baseMs: a.clockBase, incMs: a.clockInc }, aIsWhite, a.maxPlies, optionsA, optionsB)
      : playGame(a.baseline, a.candidate, opening, a.movetime, aIsWhite,
          a.maxPlies, optionsA, optionsB);
    const game1 = await play(firstAWhite);
    const game2 = await play(!firstAWhite);
    const games = [
      { aIsWhite: firstAWhite, ...game1 },
      { aIsWhite: !firstAWhite, ...game2 },
    ];
    state.pairs.push({ index: p, opening, games });
    summary = summarizeSearchSprt(state.pairs, sprtConfig);
    state.updatedAt = new Date().toISOString();
    state.summary = summary;
    writeAtomic(a.out, state);
    const pairPoints = candidatePoints(games[0]) + candidatePoints(games[1]);
    log(`pair ${p + 1}: candidate ${pairPoints}/2; LLR ${summary.llr.toFixed(3)} -> ${summary.decision}`);
    if (state.pairs.length >= a.minPairs && summary.decision !== 'continue') break;
  }

  state.updatedAt = new Date().toISOString();
  state.summary = summary;
  writeAtomic(a.out, state);
  log(`search_sprt: ${state.pairs.length} pair(s); Elo(summary) ${summary.elo === null ? 'n/a' : summary.elo.toFixed(1)}; ${summary.decision}`);
  return state;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('usage: node tools/search_sprt.mjs --baseline exe --candidate exe --out file.json [--openings file] [--movetime ms | --clock-base ms --clock-inc ms] [--max-pairs n] [--threads n] [--hash mb] [--elo0 a] [--elo1 b] [--option-a NAME=VALUE] [--option-b NAME=VALUE]');
    return;
  }
  validateArgs(args);
  await runSearchSprt(args);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch(error => { console.error(error); process.exitCode = 1; });
