#!/usr/bin/env node
// Deterministic SPSA driver for Tritium's runtime-tunable search parameters.
//
// Each iteration evaluates theta +/- c_k * Delta through paired-game matches
// using search_sprt.mjs, then applies the simultaneous-perturbation gradient.
// Parameters are normalized to [-1,1] so one learning rate works across scales.
// Match records are written to a work directory; the driver only proposes a
// candidate. It does not alter engine defaults or promote a value automatically.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import os from 'node:os';
import { runSearchSprt, loadOpenings, isClockMode } from './search_sprt.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCHEMA = 'tritium-spsa-v1';
const DEFAULT_NAMES = 'LmrBase,LmrDiv,AspWindowStartDelta,QsFpMargin';
const defaults = {
  exe: join(root, process.platform === 'win32' ? 'Tritium-tuning.exe' : 'Tritium-tuning'),
  out: null, names: DEFAULT_NAMES,
  openings: join(root, 'BENCHMARKS', 'clock_pilot', 'openings.json'),
  iterations: 5, pairs: 4, movetime: 30, maxPlies: 300, seed: 17,
  threads: 1, hash: 64, overhead: 10,
  c0: 0.1, cPower: 0.101, a0: 0.1, aPower: 0.602, stability: 10,
  clockBase: null, clockInc: 0,
};

const sha256 = text => createHash('sha256').update(text).digest('hex');

function parseArgs(argv) {
  const a = { ...defaults };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--help') { a.help = true; continue; }
    if (!key.startsWith('--') || i + 1 >= argv.length) throw new Error('expected --option value: ' + key);
    const value = argv[++i];
    switch (key) {
      case '--exe': a.exe = value; break;
      case '--out': a.out = value; break;
      case '--names': a.names = value; break;
      case '--openings': a.openings = value; break;
      case '--iterations': a.iterations = Number(value); break;
      case '--pairs': a.pairs = Number(value); break;
      case '--movetime': a.movetime = Number(value); break;
      case '--max-plies': a.maxPlies = Number(value); break;
      case '--seed': a.seed = Number(value); break;
      case '--threads': a.threads = Number(value); break;
      case '--hash': a.hash = Number(value); break;
      case '--overhead': a.overhead = Number(value); break;
      case '--clock-base': a.clockBase = Number(value); break;
      case '--clock-inc': a.clockInc = Number(value); break;
      case '--c0': a.c0 = Number(value); break;
      case '--c-power': a.cPower = Number(value); break;
      case '--a0': a.a0 = Number(value); break;
      case '--a-power': a.aPower = Number(value); break;
      case '--stability': a.stability = Number(value); break;
      default: throw new Error('unknown option ' + key);
    }
  }
  return a;
}

const intAtLeast = (x, n) => Number.isSafeInteger(x) && x >= n;
function validateArgs(a) {
  if (a.help) return;
  if (!a.out) throw new Error('--out is required');
  if (!intAtLeast(a.iterations, 0) || !intAtLeast(a.pairs, 1) || !intAtLeast(a.movetime, 1)
    || !intAtLeast(a.maxPlies, 1) || !intAtLeast(a.seed, 0) || !intAtLeast(a.threads, 1)
    || !intAtLeast(a.hash, 1) || !intAtLeast(a.overhead, 0))
    throw new Error('invalid integer setting');
  if (isClockMode(a)
    && (!intAtLeast(a.clockBase, 1) || !intAtLeast(a.clockInc, 0)))
    throw new Error('invalid clock setting');
  if (!(Number.isFinite(a.c0) && a.c0 > 0 && Number.isFinite(a.cPower) && a.cPower >= 0
    && Number.isFinite(a.a0) && a.a0 >= 0 && Number.isFinite(a.aPower) && a.aPower >= 0
    && Number.isFinite(a.stability) && a.stability >= 0))
    throw new Error('invalid SPSA hyperparameter');
  const names = Array.isArray(a.names) ? a.names : a.names.split(',').map(s => s.trim()).filter(Boolean);
  if (!names.length || new Set(names).size !== names.length) throw new Error('invalid --names list');
  a.names = names;
}

export function parseTuneRows(output) {
  const rows = [];
  for (const line of output.split(/\r?\n/)) {
    const parts = line.split(',').map(s => s.trim());
    if (parts.length !== 7 || parts[1] !== 'int') continue;
    const [name, , value, min, max, cEnd, rEnd] = parts;
    const values = [value, min, max, cEnd, rEnd].map(Number);
    if (!/^[A-Za-z0-9_]+$/.test(name) || values.some(x => !Number.isFinite(x))) continue;
    rows.push({ name, value: values[0], min: values[1], max: values[2], cEnd: values[3], rEnd: values[4] });
  }
  return rows;
}

export function readTuningParams(exe) {
  const r = spawnSync(resolve(exe), [], { input: 'tune\nquit\n', encoding: 'utf8', timeout: 20000 });
  if (r.error) throw r.error;
  const rows = parseTuneRows(r.stdout || '');
  if (!rows.length) throw new Error('no tuning parameters found; use a DO_TUNING build (make tuning)');
  return rows;
}

const midOf = p => (p.min + p.max) / 2;
const halfOf = p => (p.max - p.min) / 2;
const unitOf = p => halfOf(p) ? (p.value - midOf(p)) / halfOf(p) : 0;
function fromUnit(p, u) {
  const value = Math.round(midOf(p) + Math.max(-1, Math.min(1, u)) * halfOf(p));
  return Math.max(p.min, Math.min(p.max, value));
}

export function spsaPerturb(params, delta, c) {
  return params.map((p, i) => ({ ...p,
    value: fromUnit(p, unitOf(p) + c * delta[i]) }));
}

export function spsaUpdate(params, plus, minus, scorePlus, scoreMinus, delta, c, a) {
  if (!(c > 0 && Number.isFinite(c)) || !(a >= 0 && Number.isFinite(a)))
    throw new RangeError('invalid SPSA step sizes');
  if (!(Number.isFinite(scorePlus) && Number.isFinite(scoreMinus)))
    throw new RangeError('invalid candidate scores');
  const gradient = params.map((p, i) => {
    if (plus[i].value === minus[i].value) return 0;
    return (scorePlus - scoreMinus) / (2 * c * delta[i]);
  });
  const next = params.map((p, i) => ({ ...p,
    value: fromUnit(p, unitOf(p) + a * gradient[i]) }));
  return { params: next, gradient };
}

function writeAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = path + '.' + process.pid + '.tmp';
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n');
  renameSync(tmp, path);
}

const optionList = params => params.map(p => `${p.name}=${p.value}`);
function compactResult(state) {
  const s = state.summary;
  return { pairs: s.pairs, score: s.score, elo: s.elo, counts: s.counts,
    llr: s.llr, decision: s.decision, bootstrap: s.bootstrap ?? null };
}

export async function runSpsa(args, log = console.log) {
  validateArgs(args);
  const paramsAll = readTuningParams(args.exe);
  const byName = new Map(paramsAll.map(p => [p.name, p]));
  const params = args.names.map(name => {
    const p = byName.get(name);
    if (!p) throw new Error('unknown tuning parameter ' + name);
    if (!Number.isSafeInteger(p.min) || !Number.isSafeInteger(p.max) || p.min >= p.max)
      throw new Error('invalid bounds for ' + name);
    return { name, value: p.value, min: p.min, max: p.max };
  });
  const openings = loadOpenings(args.openings);
  const exeBytes = readFileSync(resolve(args.exe));
  const config = {
    exe: { path: resolve(args.exe), bytes: exeBytes.length, sha256: sha256(exeBytes) },
    names: args.names, openings: { path: resolve(args.openings), count: openings.length,
      sha256: sha256(JSON.stringify(openings)) },
    pairs: args.pairs, movetime: args.movetime, maxPlies: args.maxPlies, seed: args.seed,
    threads: args.threads, hash: args.hash, overhead: args.overhead,
    c0: args.c0, cPower: args.cPower, a0: args.a0, aPower: args.aPower,
    stability: args.stability,
    host: { platform: process.platform, arch: process.arch, cpus: os.cpus().length,
      cpu: os.cpus()[0]?.model ?? null, memoryBytes: os.totalmem(), node: process.version },
  };
  if (isClockMode(args))
    config.clock = { baseMs: args.clockBase, incMs: args.clockInc };
  const signature = sha256(JSON.stringify({ ...config, host: undefined }));
  let state;
  if (existsSync(args.out)) {
    state = JSON.parse(readFileSync(args.out, 'utf8'));
    if (state.schema !== SCHEMA || state.signature !== signature)
      throw new Error('existing --out does not match this tuning configuration');
  } else {
    state = { schema: SCHEMA, signature, createdAt: new Date().toISOString(), config,
      params, history: [] };
  }
  state.config = { ...state.config, iterations: args.iterations };
  const workdir = args.out + '.matches';
  mkdirSync(workdir, { recursive: true });
  log(`spsa: ${state.history.length}/${args.iterations} iterations loaded; tuning ${args.names.length} parameter(s)`);

  for (let k = state.history.length; k < args.iterations; k++) {
    const c = args.c0 / Math.pow(k + 1, args.cPower);
    const a = args.a0 / Math.pow(k + 1 + args.stability, args.aPower);
    const delta = state.params.map(p =>
      (parseInt(sha256(`${args.seed}:${k}:${p.name}`).slice(0, 2), 16) & 1) ? 1 : -1);
    const plus = spsaPerturb(state.params, delta, c);
    const minus = spsaPerturb(state.params, delta, -c);
    const iterationSeed = args.seed + k * args.pairs;
    const arms = k % 2 === 0 ? ['plus', 'minus'] : ['minus', 'plus'];
    const results = {};
    for (const arm of arms) {
      const armParams = arm === 'plus' ? plus : minus;
      const matchOut = join(workdir, `iter-${String(k + 1).padStart(4, '0')}-${arm}.json`);
      const matchArgs = {
        baseline: args.exe, candidate: args.exe, openings: args.openings,
        movetime: args.movetime, maxPlies: args.maxPlies, seed: iterationSeed,
        clockBase: args.clockBase, clockInc: args.clockInc,
        maxPairs: args.pairs, minPairs: args.pairs, threads: args.threads, hash: args.hash,
        overhead: args.overhead, elo0: -1.5, elo1: 1.5, alpha: 0.05, beta: 0.05, pseudocount: 0.1,
        evalA: null, evalB: null, out: matchOut,
        optionA: optionList(state.params), optionB: optionList(armParams),
      };
      const matchState = await runSearchSprt(matchArgs, () => {});
      results[arm] = { record: matchOut, ...compactResult(matchState) };
    }
    const updated = spsaUpdate(state.params, plus, minus,
      results.plus.score, results.minus.score, delta, c, a);
    state.params = updated.params;
    state.history.push({ iteration: k, c, a, delta,
      plus: results.plus, minus: results.minus, gradient: updated.gradient,
      paramsAfter: state.params.map(p => ({ name: p.name, value: p.value })) });
    state.updatedAt = new Date().toISOString();
    writeAtomic(args.out, state);
    log(`spsa iteration ${k + 1}: plus ${results.plus.score.toFixed(3)} minus ${results.minus.score.toFixed(3)}; `
      + state.params.map(p => `${p.name}=${p.value}`).join(' '));
  }

  state.updatedAt = new Date().toISOString();
  writeAtomic(args.out, state);
  log('spsa proposed candidate (validate independently before adoption): '
    + state.params.map(p => `${p.name}=${p.value}`).join(' '));
  return state;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('usage: node tools/spsa_search.mjs --exe Tritium-tuning.exe --out state.json [--iterations n] [--pairs n] [--names a,b,c] [--movetime ms | --clock-base ms --clock-inc ms]');
    return;
  }
  validateArgs(args);
  await runSpsa(args);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch(error => { console.error(error); process.exitCode = 1; });
