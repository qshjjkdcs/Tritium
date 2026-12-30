#!/usr/bin/env node
// Xenon boost audit: self-play with Xenon Trace enabled and count how the
// adaptive threshold behaves. This is a diagnostic, not a strength test.
//
// Usage:
//   node tools/xenon_boost_audit.mjs --engine ./Tritium.exe --pairs 2 \
//     --seed 433 --clock-base 500 --clock-inc 5 --out audit.json
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { UciEngine, chargeClock } from './uci_match.mjs';
import { openingFor, playLine } from './match_rules.mjs';

function parseArgs(argv) {
  const a = {
    engine: './Tritium.exe', pairs: 1, seed: 433,
    clockBase: 500, clockInc: 5, maxPlies: 120,
    openings: 'BENCHMARKS/clock_pilot/openings.json',
    mode: 'Boost', out: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--help') { a.help = true; continue; }
    const value = argv[++i];
    if (!key.startsWith('--') || value === undefined || value.startsWith('--'))
      throw new Error('expected --option value: ' + key);
    if (key === '--engine') a.engine = value;
    else if (key === '--pairs') a.pairs = Number(value);
    else if (key === '--seed') a.seed = Number(value);
    else if (key === '--clock-base') a.clockBase = Number(value);
    else if (key === '--clock-inc') a.clockInc = Number(value);
    else if (key === '--max-plies') a.maxPlies = Number(value);
    else if (key === '--openings') a.openings = value;
    else if (key === '--mode') a.mode = value;
    else if (key === '--out') a.out = value;
    else throw new Error('unknown option ' + key);
  }
  if (!a.help) {
    for (const k of ['pairs', 'maxPlies', 'clockBase']) {
      if (!Number.isSafeInteger(a[k]) || a[k] < 1) throw new Error('invalid --' + k.replace(/[A-Z]/g, c => '-' + c.toLowerCase()));
    }
    if (!Number.isSafeInteger(a.seed) || a.seed < 0) throw new Error('invalid --seed');
    if (!Number.isSafeInteger(a.clockInc) || a.clockInc < 0) throw new Error('invalid --clock-inc');
    if (!['Boost', 'Maximum'].includes(a.mode)) throw new Error('--mode must be Boost or Maximum');
  }
  return a;
}

function loadOpenings(path) {
  const root = resolve(import.meta.dirname, '..');
  const file = resolve(root, path);
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(raw) || raw.length === 0) throw new Error('openings JSON must be a non-empty array');
  return raw.map(entry => {
    const opening = typeof entry === 'string' ? entry : entry?.opening;
    if (typeof opening !== 'string' || !/^(startpos|fen )/.test(opening))
      throw new Error('opening must be a startpos/fen string');
    return opening;
  });
}

function parseDecision(line) {
  const m = line.match(/^info string xenon decision depth=(\d+) score_cp=(-?\d+) stability=(\d+) swing_cp=(\d+) boost=([01]) reason=(swing|close|none) elapsed_ms=(\d+) base_ms=(\d+\.\d{2}) threshold_ms=(\d+\.\d{2}) max_ms=(\d+) mode=(Boost|Maximum)$/);
  if (!m) throw new Error('unexpected Xenon trace line: ' + line);
  return {
    depth: Number(m[1]), scoreCp: Number(m[2]), stability: Number(m[3]),
    swingCp: Number(m[4]), boost: m[5] === '1', reason: m[6],
    elapsedMs: Number(m[7]), baseMs: Number(m[8]), thresholdMs: Number(m[9]),
    maxMs: Number(m[10]), mode: m[11],
  };
}

async function closeEngine(engine) {
  const closed = new Promise(resolve => engine.child.once('close', resolve));
  engine.quit();
  await Promise.race([closed, new Promise(resolve => setTimeout(resolve, 1500))]);
}

async function playAuditGame(exe, opening, args) {
  const searches = [];
  const stats = { totalSearches: 0 };
  const makeEngine = label => new UciEngine(exe, {
    options: {
      Threads: 1, Hash: 64, MultiPV: 1, HumanLike: false, Contempt: 0,
      ModularEval: false, 'Move Overhead': 10, 'Xenon Mode': args.mode, 'Xenon Trace': 'true',
    },
    onLine: line => {
      if (line.startsWith('info string xenon decision ')) {
        if (!current[label]) current[label] = [];
        current[label].push(parseDecision(line));
      } else if (line.startsWith('bestmove ')) {
        stats.totalSearches++;
        if (current[label]?.length) searches.push(current[label]);
        current[label] = [];
      }
    },
  });
  const current = { w: [], b: [] };
  const white = makeEngine('w');
  const black = makeEngine('b');
  const remaining = { w: Math.floor(args.clockBase), b: Math.floor(args.clockBase) };
  const increment = Math.floor(args.clockInc);
  let result, reason, plies = 0, moves = [];
  const started = Date.now();
  try {
    await white.init();
    await black.init();
    await white.newGame();
    await black.newGame();
    const game = await playLine(opening, args.maxPlies, async (turn, position) => {
      const moveStarted = Date.now();
      const move = await (turn === 'w' ? white : black).bestMoveClock(position,
        { wtime: remaining.w, btime: remaining.b, winc: increment, binc: increment });
      const charge = chargeClock(remaining[turn], Date.now() - moveStarted, increment);
      if (charge.flagged) throw { timeLoss: turn };
      remaining[turn] = charge.remainingMs;
      return move;
    });
    ({ result, reason, plies, moves } = game);
  } catch (error) {
    if (!error || !error.timeLoss) throw error;
    result = error.timeLoss === 'w' ? '0-1' : '1-0';
    reason = 'time-loss';
  } finally {
    await closeEngine(white);
    await closeEngine(black);
  }
  return { opening, result, reason, plies, moves, elapsedMs: Date.now() - started, remaining,
    totalSearches: stats.totalSearches, searches };
}

export function summarizeSearches(searches) {
  const summary = {
    searchesWithDecisions: 0, searchesWithBoost: 0,
    searchesWithEffectiveBoost: 0, effectiveBoostsWithNextDepth: 0,
    decisions: 0, boosts: 0, swingBoosts: 0, closeBoosts: 0,
    redundantBoosts: 0, effectiveBoosts: 0, overrunBoosts: 0,
    byReason: {}, thresholdStops: 0, stopsWithActiveBoost: 0,
    unboostedStops: 0, memory4WouldContinue: 0, memory4WouldStillStop: 0,
    memory8WouldContinue: 0, memory8WouldStillStop: 0, endedOtherwise: 0,
    byDepth: {},
  };
  const rawByDepth = {};
  for (const group of searches) {
    if (!group.length) continue;
    summary.searchesWithDecisions++;
    if (group.some(d => d.boost)) summary.searchesWithBoost++;
    let effective = false;
    for (let i = 0; i < group.length; i++) {
      const d = group[i];
      summary.decisions++;
      const depth = rawByDepth[d.depth] ??= { decisions: 0, boosts: 0, effective: 0 };
      depth.decisions++;
      if (d.boost) {
        summary.boosts++;
        depth.boosts++;
        if (d.reason === 'swing') summary.swingBoosts++;
        if (d.reason === 'close') summary.closeBoosts++;
        const reason = summary.byReason[d.reason] ??= { boosts: 0, redundant: 0, effective: 0, overrun: 0 };
        reason.boosts++;
        if (d.elapsedMs <= d.baseMs) { summary.redundantBoosts++; reason.redundant++; }
        else if (d.elapsedMs <= d.thresholdMs) {
          summary.effectiveBoosts++;
          reason.effective++;
          depth.effective++;
          effective = true;
          if (i + 1 < group.length) summary.effectiveBoostsWithNextDepth++;
        } else { summary.overrunBoosts++; reason.overrun++; }
      }
    }
    if (effective) summary.searchesWithEffectiveBoost++;
    const last = group[group.length - 1];
    const thresholdStop = last.elapsedMs > (last.boost ? last.thresholdMs : last.baseMs);
    if (!thresholdStop) { summary.endedOtherwise++; continue; }
    summary.thresholdStops++;
    if (last.boost) {
      summary.stopsWithActiveBoost++;
      continue;
    }
    summary.unboostedStops++;
    for (const window of [4, 8]) {
      const recent = group.slice(0, -1).some(d => d.boost && last.depth - d.depth <= window);
      if (!recent) continue;
      if (last.elapsedMs <= last.baseMs * 1.5 + 1e-9) summary[`memory${window}WouldContinue`]++;
      else summary[`memory${window}WouldStillStop`]++;
    }
  }
  summary.deep = { decisions: 0, boosts: 0, effective: 0 };
  for (const [depth, counts] of Object.entries(rawByDepth)) {
    if (Number(depth) <= 24) summary.byDepth[depth] = counts;
    else for (const key of ['decisions', 'boosts', 'effective']) summary.deep[key] += counts[key];
  }
  return summary;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log([
      'Xenon boost audit (self-play diagnostic; not a strength test).',
      '  node tools/xenon_boost_audit.mjs --engine ./Tritium.exe [--pairs 2] [--seed 433]',
      '    [--clock-base 500] [--clock-inc 5] [--max-plies 120]',
      '    [--openings BENCHMARKS/clock_pilot/openings.json] [--mode Boost|Maximum] [--out audit.json]',
      '',
      'Definitions:',
      '  redundant: elapsed <= base threshold, so the search would continue without the boost.',
      '  effective: base threshold < elapsed <= boosted threshold, so the boost prevents a stop.',
      '  overrun: elapsed > boosted threshold, so the search stops despite the boost.',
      '  nextDepth: an effective boost followed by another completed-depth trace line.',
    ].join('\n'));
    return;
  }
  const openings = loadOpenings(args.openings);
  const exe = resolve(args.engine);
  const games = [];
  for (let index = 0; index < args.pairs * 2; index++) {
    const opening = openingFor(openings, index, args.seed);
    const game = await playAuditGame(exe, opening, args);
    games.push(game);
    console.log(`audit game ${games.length}/${args.pairs * 2}: ${game.result} (${game.reason}, ${game.plies} plies), ${game.searches.length} searches`);
  }
  const allSearches = games.flatMap(g => g.searches);
  const summary = summarizeSearches(allSearches);
  summary.totalSearches = games.reduce((sum, game) => sum + game.totalSearches, 0);
  const report = {
    schema: 'tritium-xenon-boost-audit-v1',
    createdAt: new Date().toISOString(),
    config: { engine: exe, pairs: args.pairs, seed: args.seed, clock: { baseMs: args.clockBase, incMs: args.clockInc }, maxPlies: args.maxPlies, openings: args.openings, mode: args.mode },
    summary,
    games: games.map(g => ({ ...g, searches: undefined })),
  };
  if (args.out) writeFileSync(resolve(args.out), JSON.stringify(report, null, 2) + '\n');
  console.log('xenon_boost_audit: ' + JSON.stringify(summary));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error('xenon_boost_audit: ' + (error?.message ?? error)); process.exitCode = 1; });
}
