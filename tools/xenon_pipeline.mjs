#!/usr/bin/env node
// Xenon search-telemetry → labels → lightweight policy → held-out validation pipeline.
//
// WHAT THIS DOES (offline, local, deterministic seed; no network, no external engines):
//   1. Runs real UCI Tritium searches on a small fixed position catalogue (optionally
//      plus positions from very short deterministic engine self-play).
//   2. For every position it runs a ladder of budgets (default: depth 4, 6, 8, 10).
//      Each consecutive window (base → burst, with a deeper reference search) is one
//      counterfactual decision sample. All iteration telemetry is recorded: depth,
//      nodes, score, PV, consecutive-iteration changes, PV/best-move instability,
//      engine time and measured wall time.
//   3. Labels each base→burst window deterministically from the real alternative
//      searches. A stronger reference search is a PROXY for better move selection,
//      not ground truth; "benefit" is a search-level utility in documented units.
//      Negative benefit is possible when the burst move or stability gets worse
//      relative to the base/reference, so the pipeline does not assume deeper = better.
//   4. Splits POSITIONS (never moves/rows) deterministically into train/held-out.
//   5. Trains a tiny pure-JS GBDT (squared error) predicting `benefit` from features
//      available BEFORE the burst (base-search telemetry only), exports a compact
//      versioned policy JSON (see xenon_policy.mjs for the loader/validator/predictor),
//      and validates the policy against fixed-base and fixed-deep baselines using the
//      same per-position permitted budgets.
//
// Label definitions (defaults: moveWeight=1, stabilityWeight=0.25, stabilityCp=10):
//   moveImproved  = baseMove !== referenceMove && burstMove === referenceMove
//   moveWorsened  = baseMove === referenceMove && burstMove !== referenceMove
//   stabilityImproved = base tail unstable && burst tail stable
//   stabilityWorsened = base tail stable && burst tail unstable
//     (stable: last iteration's |score delta| <= stabilityCp AND best move unchanged)
//   benefit = moveWeight * (moveImproved - moveWorsened)
//           + stabilityWeight * (stabilityImproved - stabilityWorsened)
//   shouldBurst = benefit > 0   (strict; benefit == 0 → stop and save nodes)
//   recommended stop: stop at base if benefit <= 0, else take the burst window and
//   stop at the burst cap. Reference searches are only for labels/evaluation, never
//   granted to the runtime policy.
//
// Usage (Fusion worker):
//   node tools/xenon_pipeline.mjs --out <stateDir/xenon-policy.json> --report <path>
//        [--engine .\Tritium.exe] [--positions N] [--depth D] [--extra-depth K]
//        [--levels L] [--ref-depth R] [--budget depth|movetime|nodes]
//        [--movetime MS] [--nodes N] [--seed S] [--train-fraction F]
//   node tools/xenon_pipeline.mjs --help
//
// Defaults are intentionally quick (26 fixed positions, depth ladder 4/6/8/10,
// 2 decision windows per position, 16 tiny trees). Measured timing is in the report.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { UciEngine } from './uci_match.mjs';
import {
  POLICY_FORMAT, POLICY_SCHEMA_VERSION, MODEL_VERSION, PREDICTOR_VERSION, FEATURE_SCHEMA,
  FEATURE_NAMES, CONTEXT_KEYS, PREPROCESSING, BUDGET_MODES,
  extractFeatureVector, validatePolicy, loadPolicy, evaluatePolicy, fenPhase, contextFromBaseSearch,
} from './xenon_policy.mjs';
export { contextFromBaseSearch };

export const REPORT_SCHEMA = 'xenon-report-v1';
export const MATE_CP = 100000;
export const MAX_TREES = 256;
export const MAX_TREE_DEPTH = 8;

// Fixed, small, diverse position catalogue (26 legal positions, verified with chess.js;
// the pipeline itself does not need chess.js unless --selfplay-games > 0 is requested).
// 18 opening/middlegame/tactical positions (generated from real opening lines and
// classic combinations) + 8 simple endgames. All are standard-chess FENs.
export const CATALOGUE = Object.freeze([
  { name: 'startpos', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' },
  { name: 'italian-giuoco', fen: 'r1bqk2r/pppp1ppp/2n5/3P4/2B1n3/2b2N2/PP3PPP/R1BQ1RK1 b kq - 0 9' },
  { name: 'ruy-lopez-chigorin', fen: 'r1b2rk1/2q1bppp/p2p1n2/npp1p3/3PP3/2P2N1P/PPB2PP1/RNBQR1K1 w - - 1 12' },
  { name: 'sicilian-najdorf-english', fen: 'r2q1rk1/1p1nbppp/p2pbn2/4p3/4P1P1/1NN1BP2/PPPQ3P/2KR1B1R b - - 0 11' },
  { name: 'french-steinitz', fen: 'r1bq1rk1/pp2nppp/2n1p3/2ppP2Q/3P4/P1PB4/2P2PPP/R1B1K1NR b KQ - 6 9' },
  { name: 'caro-kann-classical', fen: 'r2qkb1r/pp1n1pp1/2p1pn1p/7P/3P1B2/3Q1NN1/PPP2PP1/2KR3R b kq - 3 12' },
  { name: 'qgd-exchange', fen: 'rn3rk1/p1p1qpp1/1p2b2p/3p4/3P4/4PN2/PP3PPP/2RQKB1R w K - 2 12' },
  { name: 'kid-gligoric', fen: 'r1bq1rk1/pppnn1bp/3p2p1/3Ppp2/2P1P3/2NN4/PP2BPPP/R1BQ1RK1 w - - 0 11' },
  { name: 'nimzo-classical', fen: 'r1b2rk1/ppq2ppp/2n1pn2/2p5/2BP4/P1P1PN2/5PPP/R1BQ1RK1 w - - 1 11' },
  { name: 'english-four-knights', fen: 'r2q1rk1/ppp1b1pp/1nn1bp2/4p3/1P6/P1NP1NP1/4PPBP/R1BQ1RK1 w - - 0 11' },
  { name: 'grunfeld-exchange', fen: 'r1b2rk1/pp1nppbp/6p1/q1p5/3PP3/2P1BN2/P2Q1PPP/2R1KB1R w K - 6 11' },
  { name: 'london-system', fen: 'r2q1rk1/pb3ppp/1pnbpn2/2ppN3/3P4/2PBP1B1/PP1N1PPP/R2Q1RK1 b - - 3 10' },
  { name: 'scotch-mieses', fen: 'r1b1k2r/ppp1nppp/3p2q1/2b1n3/3NP3/2P1B3/PP1NBPPP/R2Q1RK1 b kq - 1 10' },
  { name: 'vienna-gambit', fen: 'N1bk1b1r/pp1pq2p/2nn2p1/3Qpp2/8/1B6/PPPP1PPP/R1B1K1NR b KQ - 0 10' },
  { name: 'semi-slav-botvinnik', fen: 'r1bqkb1r/p2n1p2/2p1pn2/1p2P1B1/2pP4/2N5/PP3PPP/R2QKB1R w KQkq - 1 11' },
  { name: 'scholars-mate-threat', fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4' },
  { name: 'opera-game-mate-in-two', fen: '4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 0 16' },
  { name: 'legals-mate-setup', fen: 'r2qkbnr/ppp2ppp/2np4/4p2b/2B1P3/2N2N1P/PPPP1PP1/R1BQK2R w KQkq - 1 6' },
  { name: 'king-pawn-opposition', fen: '8/8/8/8/4k3/8/4P3/4K3 w - - 0 1' },
  { name: 'rook-pawn-endgame', fen: '8/8/8/8/3k4/8/3PK3/3R4 w - - 0 1' },
  { name: 'queen-versus-rook', fen: '8/8/8/8/3qk3/8/3RK3/8 w - - 0 1' },
  { name: 'pawn-promotion-race', fen: '8/P7/8/8/8/8/7p/K6k w - - 0 1' },
  { name: 'rook-pawns-middlegame', fen: '8/1p3ppk/p1p4p/P7/1P2P3/6P1/5PK1/3R4 w - - 0 31' },
  { name: 'knight-endgame', fen: '8/8/8/3k4/8/8/3NK3/8 w - - 0 1' },
  { name: 'bishop-pawn-endgame', fen: '8/5k2/8/4p3/4P3/5K2/8/2B5 w - - 0 1' },
  { name: 'queen-pawn-endgame', fen: '8/8/8/8/4k3/8/4P3/3QK3 w - - 0 1' },
]);

export const FAIRNESS = Object.freeze({
  localOnly: true,
  networkUsed: false,
  cloudUsed: false,
  externalEnginesUsed: false,
  sameEngineForAllArms: true,
  engineOptions: 'Threads 1, Hash 16 MiB, MultiPV 1 (CLI-overridable); ucinewgame + isready before every search.',
  budgets: 'All compared arms use identical per-position budgets. The policy may only choose the base result or the already-permitted burst window (cap = burst budget); it never exceeds the fixed-deep cap. Reference searches are offline labels only.',
  runtimeInputs: 'A runtime decision uses only this engine\'s own search telemetry (no opponent internals, external engines, books, tablebases, cloud or network).',
  competition: 'Offline telemetry collection is not a competition-time activity. Before any live burst, re-check tournament rules and organizer-imposed CPU/time/memory limits; this pipeline does not alter Tritium clock handling or enable a plugin by itself.',
});

export const LIMITATIONS = Object.freeze([
  'Elo strength is NOT established: no policy-enabled vs baseline engine match was run; all results are search-level proxy metrics.',
  'Labels are deterministic counterfactual proxies from one local engine binary; the reference-depth best move is a proxy for better move selection, not ground truth.',
  'The default sample is small (26 positions, 52 decision rows); held-out metrics have wide uncertainty and apply only to the tested engine build, budget mode and budget range.',
  'Wall-clock timings and in-process latency are single-machine measurements; policy training itself uses deterministic node counts, scores and PVs, not timings.',
  'The policy decides whether to extend an already-started search window (base -> burst); it is not wired into Tritium/UCI time management by this tool and does not prove game-level benefit.',
  'Non-depth budget modes (movetime/nodes) are supported by the generator and labels, but the default checked-in report uses depth mode; other modes are only validated when explicitly run.',
]);

const LABEL_DEFINITIONS = Object.freeze({
  phase: 'Static material phase = non-pawn material / 24, clipped to [0,1] (N/B=1, R=2, Q=4). Buckets: opening >= 0.75, middlegame >= 0.25, else endgame.',
  moveSelectionImproved: 'baseMove !== referenceMove && burstMove === referenceMove',
  moveSelectionWorsened: 'baseMove === referenceMove && burstMove !== referenceMove',
  evalStabilityImproved: 'base last iteration unstable and burst last iteration stable',
  evalStabilityWorsened: 'base last iteration stable and burst last iteration unstable',
  stable: 'last iteration has |score(last) - score(previous)| <= stabilityCp AND the best move is unchanged (needs >= 2 iterations)',
  benefit: 'moveWeight * (moveImproved - moveWorsened) + stabilityWeight * (stabilityImproved - stabilityWorsened)',
  shouldBurst: 'benefit > 0 (strict)',
  recommendedAction: 'burst when benefit > 0, otherwise stop at base; a burst never exceeds the permitted burst budget',
  extraNodes: 'burst.nodes - base.nodes (actual node count difference under the same engine state)',
});

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
function roundTo(x, digits = 3) {
  if (!Number.isFinite(x)) return x;
  const f = 10 ** digits;
  return Math.round(x * f) / f;
}
function sum(values) { let s = 0; for (const v of values) s += v; return s; }
function mean(values) { return values.length ? sum(values) / values.length : 0; }
function sha256File(path) { return createHash('sha256').update(readFileSync(path)).digest('hex'); }
function writeTextAtomic(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, text, 'utf8');
  renameSync(tmp, path);
}
function samePv(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// Deterministic PRNG used ONLY for the position-level train/held-out split.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// UCI info parsing, telemetry collection
// ---------------------------------------------------------------------------
// Parse one UCI `info` line. Returns null for non-info/non-score/missing-PV lines and
// for `info string ...`. `multipv` defaults to 1 when the engine omits it.
export function parseUciInfo(line) {
  if (typeof line !== 'string') return null;
  const trimmed = line.trim();
  if (!trimmed.startsWith('info ')) return null;
  const t = trimmed.split(/\s+/);
  if (t[1] === 'string') return null;
  const info = {
    depth: null, seldepth: null, multipv: 1, score: null, bound: null,
    nodes: null, nps: null, hashfull: null, tbhits: null, timeMs: null, pv: [],
  };
  const numKeys = {
    depth: 'depth', seldepth: 'seldepth', multipv: 'multipv', nodes: 'nodes',
    nps: 'nps', hashfull: 'hashfull', tbhits: 'tbhits', time: 'timeMs',
  };
  for (let i = 1; i < t.length;) {
    const key = t[i];
    if (key === 'pv') { info.pv = t.slice(i + 1); break; }
    if (key === 'score') {
      const type = t[i + 1];
      const value = Number(t[i + 2]);
      if ((type === 'cp' || type === 'mate') && Number.isFinite(value)) {
        info.score = { type, value };
        i += 3;
      } else { i += 1; continue; }
      if (t[i] === 'lowerbound' || t[i] === 'upperbound') { info.bound = t[i]; i++; }
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(numKeys, key)) {
      const value = Number(t[i + 1]);
      if (Number.isFinite(value)) info[numKeys[key]] = value;
      i += 2;
      continue;
    }
    i += 1;
  }
  if (!Number.isInteger(info.depth) || info.depth < 0 || !info.score || info.pv.length === 0) return null;
  if (!Number.isInteger(info.multipv) || info.multipv < 1) return null;
  return info;
}

// Score normalisation: cp stays cp; mate m becomes sign(m) * (MATE_CP - min(|m|, MATE_CP-1)),
// so mate scores dominate ordinary evaluations in deltas/feature arithmetic.
export function scoreToCp(score) {
  if (!score || (score.type !== 'cp' && score.type !== 'mate') || !Number.isFinite(score.value))
    throw new TypeError('invalid UCI score');
  if (score.type === 'cp') return score.value;
  if (score.value === 0) return 0;
  const sign = score.value > 0 ? 1 : -1;
  return sign * (MATE_CP - Math.min(Math.abs(score.value), MATE_CP - 1));
}

export function buildIterationChanges(iterations) {
  if (!Array.isArray(iterations)) throw new TypeError('iterations must be an array');
  const changes = [];
  for (let i = 1; i < iterations.length; i++) {
    const prev = iterations[i - 1], cur = iterations[i];
    changes.push({
      fromDepth: prev.depth,
      depth: cur.depth,
      scoreDeltaCp: cur.scoreCp - prev.scoreCp,
      absScoreDeltaCp: Math.abs(cur.scoreCp - prev.scoreCp),
      bestMoveChanged: cur.pv[0] !== prev.pv[0],
      pvChanged: !samePv(cur.pv, prev.pv),
      nodesDelta: (Number.isFinite(cur.nodes) && Number.isFinite(prev.nodes)) ? cur.nodes - prev.nodes : null,
      timeDeltaMs: (Number.isFinite(cur.timeMs) && Number.isFinite(prev.timeMs)) ? cur.timeMs - prev.timeMs : null,
    });
  }
  return changes;
}

function summarizeFromChanges(iterations, changes, stabilityCp) {
  const m = changes.length;
  const tail = m ? changes[m - 1] : null;
  const absDeltas = changes.map((c) => c.absScoreDeltaCp);
  const pvChanges = changes.filter((c) => c.pvChanged).length;
  const moveChanges = changes.filter((c) => c.bestMoveChanged).length;
  return {
    iterationCount: iterations.length,
    transitionCount: m,
    tailAbsScoreDeltaCp: tail ? tail.absScoreDeltaCp : 0,
    tailScoreDeltaCp: tail ? tail.scoreDeltaCp : 0,
    tailBestMoveChanged: tail ? tail.bestMoveChanged : false,
    tailPvChanged: tail ? tail.pvChanged : false,
    pvChanges,
    bestMoveChanges: moveChanges,
    pvInstability: m ? pvChanges / m : 0,
    candidateDisagreement: m ? moveChanges / m : 0,
    meanAbsScoreDeltaCp: mean(absDeltas),
    maxAbsScoreDeltaCp: absDeltas.length ? Math.max(...absDeltas) : 0,
    stable: Boolean(tail) && tail.absScoreDeltaCp <= stabilityCp && !tail.bestMoveChanged,
  };
}

export function summarizeIterations(iterations, stabilityCp = 10) {
  return summarizeFromChanges(iterations, buildIterationChanges(iterations), stabilityCp);
}

// Search one position from a clean engine state (ucinewgame) with a single UCI budget
// command. Records every completed exact iteration (multipv 1, no bound flag; the last
// info for a given depth wins) and all consecutive-iteration changes. Throws if the
// engine emits no best move or no node telemetry — no fabricated records.
export async function searchWithTelemetry(engine, fen, budget, { timeoutMs = 180000, stabilityCp = 10 } = {}) {
  if (!budget || !BUDGET_MODES.includes(budget.mode) || !Number.isInteger(budget.value) || budget.value <= 0)
    throw new TypeError('budget must be {mode: depth|movetime|nodes, value: positive integer}');
  if (typeof fen !== 'string' || fen.trim().split(/\s+/).length < 4) throw new TypeError('fen must be a valid FEN string');
  const command = budget.mode === 'depth' ? `go depth ${budget.value}`
    : budget.mode === 'movetime' ? `go movetime ${budget.value}` : `go nodes ${budget.value}`;

  await engine.newGame(); // ucinewgame + isready => no hash/history carry-over between searches
  const byDepth = new Map();
  let best = null;
  let boundLines = 0;
  let otherMultiPvLines = 0;
  const previousHook = engine._line;
  engine._line = function collectingHook(line) {
    if (/^bestmove\b/.test(line)) {
      const parts = line.trim().split(/\s+/);
      best = { move: parts[1] || null, ponder: parts[2] === 'ponder' ? (parts[3] || null) : null };
    } else {
      const info = parseUciInfo(line);
      if (info) {
        if (info.multipv !== 1) otherMultiPvLines++;
        else if (info.bound) boundLines++;
        else byDepth.set(info.depth, info);
      }
    }
    previousHook.call(this, line);
  };

  const t0 = performance.now();
  try {
    engine.send('position fen ' + fen);
    engine.send(command);
    await engine.waitFor((line) => /^bestmove\b/.test(line), timeoutMs);
  } catch (e) {
    throw new Error(`search failed (${command}) on "${fen}": ${e.message}`);
  } finally {
    engine._line = previousHook;
  }
  const wallMs = performance.now() - t0;
  if (!best || !best.move || best.move === '(none)')
    throw new Error(`engine returned no legal bestmove (${command}) on "${fen}"`);

  const iterations = [...byDepth.values()].sort((a, b) => a.depth - b.depth).map((it) => ({
    depth: it.depth,
    seldepth: it.seldepth,
    score: { type: it.score.type, value: it.score.value },
    scoreCp: scoreToCp(it.score),
    nodes: it.nodes,
    nps: it.nps,
    hashfull: it.hashfull,
    tbhits: it.tbhits,
    timeMs: it.timeMs,
    pv: it.pv.slice(),
  }));
  if (iterations.length === 0) throw new Error(`engine emitted no scored PV iterations (${command}) on "${fen}"`);
  const last = iterations[iterations.length - 1];
  if (!Number.isSafeInteger(last.nodes) || last.nodes <= 0)
    throw new Error(`engine emitted no node telemetry (${command}) on "${fen}"`);
  const changes = buildIterationChanges(iterations);
  return {
    budget: { mode: budget.mode, value: budget.value },
    command,
    bestMove: best.move,
    ponder: best.ponder,
    score: { type: last.score.type, value: last.score.value },
    scoreCp: last.scoreCp,
    depth: last.depth,
    nodes: last.nodes,
    nps: last.nps,
    hashfull: last.hashfull,
    tbhits: last.tbhits,
    timeMs: last.timeMs,
    wallMs: roundTo(wallMs, 3),
    pv: last.pv.slice(),
    iterations,
    iterationChanges: changes,
    summary: summarizeFromChanges(iterations, changes, stabilityCp),
    ignoredInfo: { boundLines, otherMultiPvLines },
  };
}

// ---------------------------------------------------------------------------
// Features (only base-search telemetry, i.e. available BEFORE the burst is granted):
// contextFromBaseSearch / extractFeatureVector live in xenon_policy.mjs so Fusion can
// import the pure runtime library without pulling in the engine/CLI module.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Counterfactual labels
// ---------------------------------------------------------------------------
export function deriveLabels({ base, burst, reference, moveWeight = 1, stabilityWeight = 0.25, stabilityCp = 10 }) {
  for (const [name, s] of [['base', base], ['burst', burst], ['reference', reference]]) {
    if (!s || typeof s.bestMove !== 'string' || !s.bestMove) throw new TypeError(`${name} search missing bestMove`);
    if (!Array.isArray(s.iterations) || s.iterations.length === 0) throw new TypeError(`${name} search missing iterations`);
    if (!Number.isFinite(s.nodes) || s.nodes < 0) throw new TypeError(`${name} search missing nodes`);
  }
  if (!(moveWeight >= 0) || !(stabilityWeight >= 0) || !(stabilityCp >= 0))
    throw new RangeError('label weights and stabilityCp must be non-negative');
  const baseSummary = summarizeIterations(base.iterations, stabilityCp);
  const burstSummary = summarizeIterations(burst.iterations, stabilityCp);
  const baseMove = base.bestMove, burstMove = burst.bestMove, refMove = reference.bestMove;
  const baseAgrees = baseMove === refMove;
  const burstAgrees = burstMove === refMove;
  const moveChanged = baseMove !== burstMove;
  const moveImproved = !baseAgrees && burstAgrees;
  const moveWorsened = baseAgrees && !burstAgrees;
  const unresolvedMoveChange = moveChanged && !moveImproved && !moveWorsened;
  const stabilityImproved = !baseSummary.stable && burstSummary.stable;
  const stabilityWorsened = baseSummary.stable && !burstSummary.stable;

  const moveContribution = moveWeight * ((moveImproved ? 1 : 0) - (moveWorsened ? 1 : 0));
  const stabilityContribution = stabilityWeight * ((stabilityImproved ? 1 : 0) - (stabilityWorsened ? 1 : 0));
  const benefit = moveContribution + stabilityContribution;
  const shouldBurst = benefit > 0;
  const extraNodes = burst.nodes - base.nodes;
  const extraWallTimeMs = Number.isFinite(burst.wallMs) && Number.isFinite(base.wallMs) ? burst.wallMs - base.wallMs : null;
  const extraEngineTimeMs = Number.isFinite(burst.timeMs) && Number.isFinite(base.timeMs) ? burst.timeMs - base.timeMs : null;
  return {
    moveSelection: {
      baseMove, burstMove, referenceMove: refMove, changed: moveChanged,
      improved: moveImproved, worsened: moveWorsened, unresolved: unresolvedMoveChange,
      baseAgreesWithReference: baseAgrees, burstAgreesWithReference: burstAgrees,
    },
    stability: {
      base: {
        stable: baseSummary.stable,
        tailAbsScoreDeltaCp: baseSummary.tailAbsScoreDeltaCp,
        tailBestMoveChanged: baseSummary.tailBestMoveChanged,
      },
      burst: {
        stable: burstSummary.stable,
        tailAbsScoreDeltaCp: burstSummary.tailAbsScoreDeltaCp,
        tailBestMoveChanged: burstSummary.tailBestMoveChanged,
      },
      improved: stabilityImproved,
      worsened: stabilityWorsened,
    },
    contributions: { move: moveContribution, stability: stabilityContribution },
    benefit,
    shouldBurst,
    recommendedAction: shouldBurst ? 'burst' : 'stop',
    recommendedStopBudget: shouldBurst ? (burst.budget?.value ?? null) : (base.budget?.value ?? null),
    extraNodes,
    extraEngineTimeMs,
    extraWallTimeMs,
    benefitPerKiloNode: extraNodes > 0 ? benefit / (extraNodes / 1000) : null,
    probe: 'deterministic search-level counterfactual proxy; not game outcome, strength or Elo',
  };
}

// ---------------------------------------------------------------------------
// Position-level deterministic split
// ---------------------------------------------------------------------------
export function splitPositions(positions, { seed = 1, trainFraction = 0.7 } = {}) {
  if (!Array.isArray(positions) || positions.length < 2)
    throw new Error('at least 2 positions are required for a train/held-out split');
  if (!Number.isInteger(seed)) throw new TypeError('seed must be an integer');
  if (!(Number.isFinite(trainFraction) && trainFraction > 0 && trainFraction < 1))
    throw new RangeError('trainFraction must be in (0,1)');
  const n = positions.length;
  const order = positions.map((_, i) => i);
  const rng = mulberry32(seed);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const trainCount = Math.max(1, Math.min(n - 1, Math.round(n * trainFraction)));
  const trainIndexes = new Set(order.slice(0, trainCount));
  return positions.map((p, i) => ({ ...p, split: trainIndexes.has(i) ? 'train' : 'heldout' }));
}

export function assertDisjointPositionSplit(trainSamples, heldOutSamples) {
  const trainPositions = new Set(trainSamples.map((s) => s.positionId));
  for (const s of heldOutSamples) {
    if (trainPositions.has(s.positionId))
      throw new Error(`position split leak: position ${s.positionId} appears in both train and held-out rows`);
  }
  return true;
}

// ---------------------------------------------------------------------------
// Optional short deterministic self-play positions (requires chess.js under tools/node_modules)
// ---------------------------------------------------------------------------
function applyUciMove(board, uci) {
  try {
    const mv = { from: uci.slice(0, 2), to: uci.slice(2, 4) };
    if (uci.length > 4) mv.promotion = uci[4];
    return Boolean(board.move(mv));
  } catch { return false; }
}

export async function generateSelfPlayPositions({
  enginePath, games = 1, depth = 3, maxPlies = 12, stride = 4, seed = 1,
  threads = 1, hash = 16, timeoutMs = 60000,
}) {
  if (games <= 0) return [];
  let Chess;
  try { ({ Chess } = await import('chess.js')); }
  catch (e) { throw new Error('self-play positions need the chess.js package (tools/node_modules): ' + e.message); }
  const openings = [[], ['e2e4', 'e7e5'], ['d2d4', 'd7d5'], ['c2c4', 'e7e5'], ['g1f3', 'd7d5'], ['e2e4', 'c7c5']];
  const engine = new UciEngine(enginePath, { options: { Threads: threads, Hash: hash, MultiPV: 1 } });
  const out = [];
  const seen = new Set();
  try {
    await engine.init();
    for (let g = 0; g < games; g++) {
      await engine.newGame();
      const board = new Chess();
      const opening = openings[Math.abs(seed + g) % openings.length];
      const played = [];
      for (const uci of opening) {
        if (!applyUciMove(board, uci)) throw new Error('self-play opening move was rejected: ' + uci);
        played.push(uci);
      }
      while (played.length < maxPlies && !board.isGameOver()) {
        engine.send('position startpos' + (played.length ? ' moves ' + played.join(' ') : ''));
        engine.send('go depth ' + depth);
        let line;
        try { line = await engine.waitFor((l) => /^bestmove\b/.test(l), timeoutMs); }
        catch (e) { throw new Error(`self-play search failed: ${e.message}`); }
        const uci = line.trim().split(/\s+/)[1];
        if (!uci || uci === '(none)') break;
        if (!applyUciMove(board, uci)) throw new Error('self-play engine returned an illegal move: ' + uci);
        played.push(uci);
        if (played.length % stride === 0) {
          const fen = board.fen();
          if (!seen.has(fen)) {
            seen.add(fen);
            out.push({ name: `selfplay-g${g + 1}-ply${played.length}`, fen, source: 'selfplay' });
          }
        }
      }
    }
  } finally { engine.quit(); }
  return out;
}

// ---------------------------------------------------------------------------
// Tiny deterministic GBDT (squared error, depth-limited CART on residuals)
// ---------------------------------------------------------------------------
function evalTree(tree, x) {
  let node = tree;
  while (node.value === undefined) node = x[node.feature] <= node.threshold ? node.left : node.right;
  return node.value;
}

export function trainGbdtModel({
  X, y, clip, trees = 16, maxDepth = 2, learningRate = 0.1, minSamplesLeaf = 2,
  l2 = 0, minGain = 1e-9, decisionThreshold = 0, sampleWeights = null, hardExampleGamma = 0,
}) {
  if (!Array.isArray(X) || X.length === 0) throw new Error('training matrix X must be a non-empty array');
  if (!Array.isArray(y) || y.length !== X.length) throw new Error('y must have one value per training row');
  const n = X.length;
  const p = Array.isArray(X[0]) ? X[0].length : 0;
  if (p === 0) throw new Error('training rows must have at least one feature');
  for (let i = 0; i < n; i++) {
    if (!Array.isArray(X[i]) || X[i].length !== p || !X[i].every(Number.isFinite))
      throw new TypeError(`X[${i}] must be an array of ${p} finite numbers`);
    if (!Number.isFinite(y[i])) throw new TypeError(`y[${i}] must be finite`);
  }
  let initialWeights = null;
  if (sampleWeights !== null && sampleWeights !== undefined) {
    if (!Array.isArray(sampleWeights) || sampleWeights.length !== n) throw new TypeError('sampleWeights must have one nonnegative finite value per training row');
    initialWeights = sampleWeights.map((w) => {
      if (!(Number.isFinite(w) && w >= 0)) throw new TypeError('sampleWeights must be nonnegative finite numbers');
      return w;
    });
    if (!(initialWeights.reduce((a, b) => a + b, 0) > 0)) throw new RangeError('sampleWeights total must be positive');
  }
  if (p !== FEATURE_NAMES.length) throw new Error(`X rows must have ${FEATURE_NAMES.length} features`);
  if (!Number.isInteger(trees) || trees < 0 || trees > MAX_TREES) throw new RangeError(`trees must be an integer in [0,${MAX_TREES}]`);
  if (!Number.isInteger(maxDepth) || maxDepth < 1 || maxDepth > MAX_TREE_DEPTH) throw new RangeError(`maxDepth must be an integer in [1,${MAX_TREE_DEPTH}]`);
  if (!(Number.isFinite(learningRate) && learningRate > 0 && learningRate <= 1)) throw new RangeError('learningRate must be in (0,1]');
  if (!Number.isInteger(minSamplesLeaf) || minSamplesLeaf < 1) throw new RangeError('minSamplesLeaf must be a positive integer');
  if (!(Number.isFinite(l2) && l2 >= 0)) throw new RangeError('l2 must be >= 0');
  if (!(Number.isFinite(minGain) && minGain >= 0)) throw new RangeError('minGain must be >= 0');
  if (!Number.isFinite(decisionThreshold)) throw new RangeError('decisionThreshold must be finite');
  if (!(Number.isFinite(hardExampleGamma) && hardExampleGamma >= 0)) throw new RangeError('hardExampleGamma must be >= 0');
  if (!clip || !Number.isFinite(clip.min) || !Number.isFinite(clip.max) || clip.min > clip.max)
    throw new RangeError('clip must be {min,max} finite with min <= max');

  const round8 = (v) => Math.round(v * 1e8) / 1e8;
  let currentWeights = initialWeights || new Array(n).fill(1);
  const weightedMean = (values, weights) => {
    let sw = 0, sv = 0;
    for (let i = 0; i < values.length; i++) { sw += weights[i]; sv += weights[i] * values[i]; }
    return sv / sw;
  };
  const baseScore = round8(weightedMean(y, currentWeights));
  const pred = new Array(n).fill(baseScore);
  const resultTrees = [];
  // Feature order depends only on X, never on predictions. Sort once per
  // feature and filter this order at each node instead of re-sorting every
  // node/tree (same tie ordering, lower training cost).
  const sortedByFeature = Array.from({ length: p }, (_, f) => {
    const order = Array.from({ length: n }, (_, i) => i);
    return order.sort((a, b) => (X[a][f] - X[b][f]) || (a - b));
  });

  const grow = (indices, depth) => {
    const count = indices.length;
    let totalSum = 0, totalWeight = 0;
    for (const i of indices) {
      totalSum += currentWeights[i] * (y[i] - pred[i]);
      totalWeight += currentWeights[i];
    }
    const leafNode = () => ({ value: round8(totalSum / (totalWeight + l2)) });
    if (depth >= maxDepth || count < 2 * minSamplesLeaf) return leafNode();

    let best = null;
    let bestGain = minGain;
    const member = new Uint8Array(n);
    for (const i of indices) member[i] = 1;
    for (let f = 0; f < p; f++) {
      const pairs = [];
      for (const i of sortedByFeature[f]) if (member[i]) pairs.push([X[i][f], i]);
      let leftSum = 0, leftWeight = 0;
      for (let k = 0; k < count - 1; k++) {
        const li = pairs[k][1];
        leftSum += currentWeights[li] * (y[li] - pred[li]);
        leftWeight += currentWeights[li];
        const leftCount = k + 1, rightCount = count - leftCount;
        if (leftCount < minSamplesLeaf || rightCount < minSamplesLeaf) continue;
        const a = pairs[k][0], b = pairs[k + 1][0];
        if (a === b) continue;
        const rightSum = totalSum - leftSum;
        const rightWeight = totalWeight - leftWeight;
        const gain = (leftWeight > 0 ? (leftSum * leftSum) / leftWeight : 0) +
          (rightWeight > 0 ? (rightSum * rightSum) / rightWeight : 0) -
          (totalSum * totalSum) / totalWeight;
        // Strict improvement with a tiny tie tolerance => lowest feature index then
        // lowest threshold wins exact ties. Deterministic for a given row order.
        if (gain > bestGain + 1e-12) { bestGain = gain; best = { f, threshold: (a + b) / 2, k, pairs }; }
      }
    }
    if (!best) return leafNode();
    const leftIdx = best.pairs.slice(0, best.k + 1).map((q) => q[1]);
    const rightIdx = best.pairs.slice(best.k + 1).map((q) => q[1]);
    return {
      feature: best.f,
      threshold: best.threshold,
      left: grow(leftIdx, depth + 1),
      right: grow(rightIdx, depth + 1),
    };
  };

  for (let t = 0; t < trees; t++) {
    const tree = grow(Array.from({ length: n }, (_, i) => i), 0);
    if (tree.value !== undefined) break; // no split improves the loss; keep the simpler model
    resultTrees.push(tree);
    for (let i = 0; i < n; i++) pred[i] += learningRate * evalTree(tree, X[i]);
    if (hardExampleGamma > 0) {
      const baseWeights = initialWeights || new Array(n).fill(1);
      let meanRaw = 0;
      const raw = new Array(n);
      for (let i = 0; i < n; i++) { raw[i] = Math.pow(Math.abs(y[i] - pred[i]) + 1e-6, hardExampleGamma); meanRaw += raw[i]; }
      meanRaw /= n;
      currentWeights = baseWeights.map((w, i) => Math.max(1e-9, w * raw[i] / meanRaw));
    }
  }

  return {
    type: 'gbdt',
    target: 'benefit',
    loss: 'squared_error',
    baseScore,
    learningRate,
    trees: resultTrees,
    decisionThreshold,
    decisionRule: 'burst_if_predicted_benefit_gt_threshold',
    predictionClip: { min: clip.min, max: clip.max },
    fallback: { action: 'stop', predictedBenefit: 0 },
    hyperparameters: {
      treesRequested: trees, treesUsed: resultTrees.length, maxDepth,
      minSamplesLeaf, l2, minGain,
    },
  };
}

// ---------------------------------------------------------------------------
// Package assembly
// ---------------------------------------------------------------------------
export function buildLabelsMetadata(config) {
  return {
    target: 'benefit',
    unit: 'utility units (search-level counterfactual proxy; not Elo)',
    moveWeight: config.moveWeight,
    stabilityWeight: config.stabilityWeight,
    stabilityThresholdCp: config.stabilityCp,
    shouldBurstRule: 'benefit > 0',
    decisionThresholdNote: 'model.model.decisionThreshold applies to predicted benefit; 0 by default',
    definitions: LABEL_DEFINITIONS,
  };
}

export function buildPolicyPackage({ model, labels, budgetMode, training, heldOut }) {
  return {
    format: POLICY_FORMAT,
    schemaVersion: POLICY_SCHEMA_VERSION,
    modelVersion: MODEL_VERSION,
    compatibility: {
      predictor: PREDICTOR_VERSION,
      featureSchema: FEATURE_SCHEMA,
      budgetModes: [budgetMode],
      engineInfoFields: ['depth', 'multipv 1', 'score cp|mate', 'nodes', 'pv', 'bestmove'],
      runtimeInputs: [...CONTEXT_KEYS],
      notes: 'Pure-JS GBDT predictor over features derived from the current base search only. Trained and validated for the listed budget mode(s); do not apply outside them without re-validation.',
    },
    labels,
    features: [...FEATURE_NAMES],
    preprocessing: JSON.parse(JSON.stringify(PREPROCESSING)),
    model,
    training,
    heldOut,
  };
}

// ---------------------------------------------------------------------------
// Held-out validation
// ---------------------------------------------------------------------------
export function flattenDecisions(positions) {
  const out = [];
  for (const pos of positions) {
    for (const dec of pos.decisions) {
      const base = pos.tiers[dec.baseTier], burst = pos.tiers[dec.burstTier], reference = pos.tiers[dec.referenceTier];
      if (!base || !burst || !reference) throw new Error(`decision ${dec.id} references a missing tier`);
      out.push({
        ...dec,
        name: pos.name,
        source: pos.source,
        searches: { base, burst, reference },
      });
    }
  }
  return out;
}

export function evaluateHeldOut(samples, policy) {
  const held = samples.filter((s) => s.split === 'heldout');
  if (held.length === 0) throw new Error('no held-out samples to evaluate');
  const seenIds = new Set();
  let tp = 0, fp = 0, tn = 0, fn = 0;
  let maeSum = 0, mseSum = 0;
  let policyBenefit = 0, policyNodes = 0, policyExtraNodes = 0;
  let baseNodesTotal = 0, deepNodesTotal = 0, deepExtraNodesTotal = 0;
  let deepBenefit = 0, oracleBenefit = 0, oracleNodes = 0, oracleExtraNodes = 0;
  let wastedBursts = 0, wastedBurstNodes = 0, missedBursts = 0, missedBenefit = 0;
  const predictions = [];
  for (const s of held) {
    if (seenIds.has(s.id)) throw new Error('duplicate held-out sample id: ' + s.id);
    seenIds.add(s.id);
    const base = s.searches?.base, burst = s.searches?.burst;
    if (!base || !burst) throw new Error(`held-out sample ${s.id} is missing base/burst searches`);
    if (!Number.isSafeInteger(base.nodes) || base.nodes < 0 || !Number.isSafeInteger(burst.nodes) || burst.nodes < 0)
      throw new Error(`held-out sample ${s.id} has invalid node counts`);
    const extraNodes = burst.nodes - base.nodes;
    if (extraNodes < 0) throw new Error(`held-out sample ${s.id} has burst nodes below base nodes`);
    const truth = Boolean(s.labels.shouldBurst);
    const benefit = s.labels.benefit;
    if (!Number.isFinite(benefit)) throw new Error(`held-out sample ${s.id} has non-finite benefit`);
    const decision = evaluatePolicy(policy, s.features);
    const burstChosen = decision.action === 'burst';
    const realizedBenefit = burstChosen ? benefit : 0;
    const extraUsed = burstChosen ? extraNodes : 0;
    const nodesUsed = base.nodes + extraUsed;
    if (burstChosen && benefit <= 0) { wastedBursts++; wastedBurstNodes += extraNodes; }
    if (!burstChosen && benefit > 0) { missedBursts++; missedBenefit += benefit; }
    if (truth && burstChosen) tp++; else if (!truth && burstChosen) fp++;
    else if (truth && !burstChosen) fn++; else tn++;

    maeSum += Math.abs(decision.predictedBenefit - benefit);
    mseSum += (decision.predictedBenefit - benefit) ** 2;
    policyBenefit += realizedBenefit;
    policyExtraNodes += extraUsed;
    policyNodes += nodesUsed;
    baseNodesTotal += base.nodes;
    deepNodesTotal += burst.nodes;
    deepExtraNodesTotal += extraNodes;
    deepBenefit += benefit;
    const oracleTakes = benefit > 0;
    oracleBenefit += oracleTakes ? benefit : 0;
    oracleExtraNodes += oracleTakes ? extraNodes : 0;
    oracleNodes += base.nodes + (oracleTakes ? extraNodes : 0);

    predictions.push({
      id: s.id, positionId: s.positionId, fen: s.fen,
      benefit, predictedBenefit: decision.predictedBenefit,
      shouldBurst: truth, action: decision.action, correct: burstChosen === truth,
      fallbackUsed: decision.fallbackUsed,
      realizedBenefit, baseNodes: base.nodes, burstNodes: burst.nodes,
      extraNodesUsed: extraUsed, nodesUsed,
      baseBestMove: base.bestMove, burstBestMove: burst.bestMove,
      referenceBestMove: s.searches.reference?.bestMove ?? null,
    });
  }
  const n = held.length;
  const correct = tp + tn;
  const positionCount = new Set(held.map((s) => s.positionId)).size;
  return {
    n, nPositions: positionCount, positives: tp + fn, predictedBursts: tp + fp,
    burstRate: (tp + fp) / n, positiveRate: (tp + fn) / n,
    accuracy: correct / n,
    alwaysStopAccuracy: (tn + fp) / n, alwaysBurstAccuracy: (tp + fn) / n,
    confusion: { tp, fp, tn, fn },
    mae: maeSum / n, rmse: Math.sqrt(mseSum / n),
    policy: { benefitCaptured: policyBenefit, totalNodes: policyNodes, extraNodes: policyExtraNodes, bursts: tp + fp },
    fixedBase: { benefit: 0, totalNodes: baseNodesTotal, extraNodes: 0 },
    fixedDeep: { benefit: deepBenefit, totalNodes: deepNodesTotal, extraNodes: deepExtraNodesTotal },
    oracle: { benefit: oracleBenefit, totalNodes: oracleNodes, extraNodes: oracleExtraNodes },
    benefitCaptureFractionOfFixedDeep: deepBenefit > 0 ? policyBenefit / deepBenefit : null,
    benefitRegretVsOracle: oracleBenefit - policyBenefit,
    costSavedNodesVsFixedDeep: deepNodesTotal - policyNodes,
    costSavedFractionVsFixedDeep: deepNodesTotal > 0 ? (deepNodesTotal - policyNodes) / deepNodesTotal : null,
    extraNodesVsFixedBase: policyExtraNodes,
    extraNodeFractionVsFixedBase: baseNodesTotal > 0 ? policyExtraNodes / baseNodesTotal : null,
    benefitAdvantageVsFixedBase: policyBenefit,
    benefitAdvantageVsFixedDeep: policyBenefit - deepBenefit,
    wastedBursts, wastedBurstNodes, missedBursts, missedBenefit,
    predictions,
  };
}

export function measureDecisionLatency(policy, samples, { iterations = 20000 } = {}) {
  if (!Array.isArray(samples) || samples.length === 0) throw new Error('latency measurement needs samples');
  if (!Number.isInteger(iterations) || iterations < 1) throw new RangeError('iterations must be a positive integer');
  const vectors = samples.map((s) => Array.isArray(s.featureVector) ? s.featureVector : extractFeatureVector(s.features));
  const contexts = samples.map((s) => s.features);
  for (let i = 0; i < Math.min(1000, iterations); i++) evaluatePolicy(policy, vectors[i % vectors.length]);
  let sink = 0;
  const t0 = performance.now();
  for (let i = 0; i < iterations; i++) sink += evaluatePolicy(policy, vectors[i % vectors.length]).predictedBenefit;
  const decisionMs = performance.now() - t0;
  const t1 = performance.now();
  for (let i = 0; i < iterations; i++) sink += extractFeatureVector(contexts[i % contexts.length])[4];
  const featureMs = performance.now() - t1;
  return {
    iterations,
    meanDecisionMicros: roundTo((decisionMs * 1000) / iterations, 4),
    decisionTotalMs: roundTo(decisionMs, 3),
    meanFeatureExtractionMicros: roundTo((featureMs * 1000) / iterations, 4),
    featureExtractionTotalMs: roundTo(featureMs, 3),
    checksum: roundTo(sink, 6),
    note: 'In-process JS timing only: precomputed feature vectors for decision latency; excludes JSON load, UCI search and I/O. Single machine, not a hard real-time guarantee.',
  };
}

// ---------------------------------------------------------------------------
// CLI configuration
// ---------------------------------------------------------------------------
export function defaultConfig() {
  return {
    out: null, report: null, data: null, engine: './Tritium.exe',
    positions: 26, budgetMode: 'depth', depth: 4, extraDepth: 2, refDepth: null, levels: 2,
    movetime: 50, nodes: 5000, seed: 1, trainFraction: 0.7,
    trees: 16, treeDepth: 2, learningRate: 0.1, minLeaf: 2, l2: 0, threshold: 0,
    burstWeight: 1, hardExampleGamma: 0,
    stabilityCp: 10, moveWeight: 1, stabilityWeight: 0.25,
    threads: 1, hash: 16, timeoutMs: 180000,
    selfplayGames: 0, selfplayDepth: 3, selfplayPlies: 12, selfplayStride: 4,
    latencyIterations: 20000, quiet: false, help: false,
  };
}

export function defaultReportPath(out) {
  return out.toLowerCase().endsWith('.json') ? out.slice(0, -5) + '.report.json' : out + '.report.json';
}

export function usage() {
  return [
    'Xenon search-telemetry / policy pipeline (local Tritium UCI engine; no network)',
    '',
    'Usage:',
    '  node tools/xenon_pipeline.mjs --out <xenon-policy.json> [--report <report.json>] [options]',
    '',
    'Required:',
    '  --out <path>                 Versioned policy JSON to write.',
    'Common:',
    '  --report <path>              Evaluation report with full telemetry (default: <out>.report.json).',
    '  --engine <path>              UCI engine binary (default: ./Tritium.exe).',
    '  --positions <N>              Decision positions in the sample, >=2 (default: 26, the fixed catalogue).',
    '  --budget <depth|movetime|nodes>  Budget unit (default: depth).',
    '  --depth <D>                  Base depth of the first window in depth mode (default: 4).',
    '  --extra-depth <K>            Extra plies per window in depth mode (default: 2).',
    '  --levels <L>                 Consecutive base->burst windows per position (default: 2; tiers 4,6,8,10).',
    '  --ref-depth <R>              Only with --budget depth --levels 1: explicit deeper reference depth.',
    '  --movetime <ms>              Base movetime for --budget movetime (default: 50; tiers m,2m,3m,...).',
    '  --nodes <N>                  Base nodes for --budget nodes (default: 5000; tiers N,2N,3N,...).',
    '  --seed <S>                   Deterministic split seed (default: 1).',
    '  --train-fraction <F>         Fraction of positions used for training, in (0,1) (default: 0.7).',
    '  --trees <T>                  GBDT trees (default: 16). --tree-depth <H> (default: 2).',
    '  --learning-rate <r>          GBDT shrinkage in (0,1] (default: 0.1). --min-leaf <n> (default: 2). --l2 <v> (default: 0).',
    '  --threshold <v>              Decision threshold on predicted benefit (default: 0; burst iff predicted > v).',
    '  --burst-weight <w>           Hard-example/class weight for shouldBurst rows (default: 1, unweighted).',
    '  --hard-example-gamma <g>     Residual hard-example reweighting exponent (default: 0, off).',
    '  --stability-cp <cp>          Tail stability threshold (default: 10).',
    '  --move-weight <w>            Label weight for reference-agreed move improvement (default: 1).',
    '  --stability-weight <w>       Label weight for stability improvement (default: 0.25).',
    '  --threads <n> --hash <mb> --timeout-ms <ms>   Engine options/timeout (defaults: 1, 16, 180000).',
    '  --selfplay-games <g>         Optional: add positions from g short deterministic self-play games (needs chess.js).',
    '  --selfplay-depth <d> --selfplay-plies <p> --selfplay-stride <s>   Self-play controls (defaults: 3, 12, 4).',
    '  --latency-iterations <n>     In-process predictor timing reps (default: 20000).',
    '  --data <path>                Optional JSONL export of labelled decision rows (digests, not full traces).',
    '  --quiet                      Suppress the final console summary.',
    '  --help, -h                   Show this help.',
    '',
    'Examples:',
    '  node tools/xenon_pipeline.mjs --out state/xenon-policy.json --report state/xenon-report.json',
    '  node tools/xenon_pipeline.mjs --out x.json --report r.json --positions 8 --depth 2 --extra-depth 1 --levels 1',
    '  node tools/xenon_pipeline.mjs --out x.json --report r.json --budget movetime --movetime 50 --levels 1',
    '',
    'Notes: Elo is NOT measured. Labels are deterministic counterfactual search-level proxies',
    'from real UCI searches under fixed engine options. See report.fairness and report.limitations.',
  ].join('\n');
}

export function parseArgs(argv) {
  const cfg = defaultConfig();
  const numericKeys = {
    '--positions': 'positions', '--depth': 'depth', '--extra-depth': 'extraDepth', '--ref-depth': 'refDepth',
    '--levels': 'levels', '--movetime': 'movetime', '--nodes': 'nodes', '--seed': 'seed',
    '--train-fraction': 'trainFraction', '--trees': 'trees', '--tree-depth': 'treeDepth',
    '--learning-rate': 'learningRate', '--min-leaf': 'minLeaf', '--l2': 'l2', '--threshold': 'threshold',
    '--burst-weight': 'burstWeight', '--hard-example-gamma': 'hardExampleGamma',
    '--stability-cp': 'stabilityCp', '--move-weight': 'moveWeight', '--stability-weight': 'stabilityWeight',
    '--threads': 'threads', '--hash': 'hash', '--timeout-ms': 'timeoutMs',
    '--selfplay-games': 'selfplayGames', '--selfplay-depth': 'selfplayDepth',
    '--selfplay-plies': 'selfplayPlies', '--selfplay-stride': 'selfplayStride',
    '--latency-iterations': 'latencyIterations',
  };
  const stringKeys = {
    '--out': 'out', '--report': 'report', '--data': 'data', '--engine': 'engine', '--budget': 'budgetMode',
  };
  for (let i = 0; i < argv.length; i++) {
    let arg = argv[i];
    let value;
    if (arg === '--help' || arg === '-h') { cfg.help = true; continue; }
    if (arg === '--quiet') { cfg.quiet = true; continue; }
    const eq = arg.indexOf('=');
    if (eq > 0) { value = arg.slice(eq + 1); arg = arg.slice(0, eq); }
    if (Object.prototype.hasOwnProperty.call(stringKeys, arg)) {
      if (value === undefined) value = argv[++i];
      if (value === undefined || value === '') throw new Error('Missing value for ' + arg);
      cfg[stringKeys[arg]] = value;
    } else if (Object.prototype.hasOwnProperty.call(numericKeys, arg)) {
      if (value === undefined) value = argv[++i];
      if (value === undefined || String(value).trim() === '') throw new Error('Missing value for ' + arg);
      const n = Number(value);
      if (!Number.isFinite(n)) throw new Error(`Invalid number for ${arg}: ${value}`);
      cfg[numericKeys[arg]] = n;
    } else {
      throw new Error('Unknown argument ' + arg);
    }
  }
  if (cfg.help) return cfg;
  if (!cfg.out) throw new Error('--out is required (use --help for usage)');
  if (!cfg.report) cfg.report = defaultReportPath(cfg.out);
  validateConfig(cfg);
  return cfg;
}

export function resolveBudgets(cfg) {
  let values;
  if (cfg.budgetMode === 'depth') {
    if (cfg.levels === 1) {
      const ref = cfg.refDepth === null || cfg.refDepth === undefined
        ? cfg.depth + 2 * cfg.extraDepth : cfg.refDepth;
      values = [cfg.depth, cfg.depth + cfg.extraDepth, ref];
    } else {
      values = Array.from({ length: cfg.levels + 2 }, (_, i) => cfg.depth + i * cfg.extraDepth);
    }
  } else {
    const unit = cfg.budgetMode === 'movetime' ? cfg.movetime : cfg.nodes;
    values = Array.from({ length: cfg.levels + 2 }, (_, i) => unit * (i + 1));
  }
  const tiers = values.map((value) => ({ mode: cfg.budgetMode, value }));
  const windows = [];
  for (let l = 0; l < cfg.levels; l++) {
    const base = tiers[l], burst = tiers[l + 1], reference = tiers[l + 2];
    windows.push({
      window: l, baseTier: l, burstTier: l + 1, referenceTier: l + 2,
      mode: cfg.budgetMode, base: base.value, burst: burst.value, reference: reference.value,
      extra: burst.value - base.value, permittedMax: burst.value,
    });
  }
  return { mode: cfg.budgetMode, levels: cfg.levels, tiers, windows };
}

export function validateConfig(cfg) {
  const fail = (msg) => { throw new Error('Invalid configuration: ' + msg); };
  if (typeof cfg.out !== 'string' || !cfg.out.trim()) fail('--out is required');
  if (typeof cfg.report !== 'string' || !cfg.report.trim()) fail('--report must be a non-empty path');
  if (typeof cfg.engine !== 'string' || !cfg.engine.trim()) fail('--engine must be a non-empty path');
  if (resolve(cfg.out) === resolve(cfg.report)) fail('--out and --report must be different files');
  if (cfg.data !== null && (typeof cfg.data !== 'string' || !cfg.data.trim())) fail('--data must be a non-empty path');
  if (!BUDGET_MODES.includes(cfg.budgetMode)) fail(`--budget must be one of ${BUDGET_MODES.join(', ')}`);
  if (!Number.isInteger(cfg.levels) || cfg.levels < 1 || cfg.levels > 6) fail('--levels must be an integer in [1,6]');
  if (!Number.isInteger(cfg.positions) || cfg.positions < 2) fail('--positions must be an integer >= 2');
  if (!Number.isInteger(cfg.seed)) fail('--seed must be an integer');
  if (!(Number.isFinite(cfg.trainFraction) && cfg.trainFraction > 0 && cfg.trainFraction < 1))
    fail('--train-fraction must be in (0,1)');
  if (!Number.isInteger(cfg.threads) || cfg.threads < 1 || cfg.threads > 256) fail('--threads must be an integer in [1,256]');
  if (!Number.isInteger(cfg.hash) || cfg.hash < 1 || cfg.hash > 65536) fail('--hash must be an integer in [1,65536]');
  if (!Number.isInteger(cfg.timeoutMs) || cfg.timeoutMs < 100) fail('--timeout-ms must be an integer >= 100');
  if (!Number.isInteger(cfg.trees) || cfg.trees < 0 || cfg.trees > MAX_TREES) fail(`--trees must be an integer in [0,${MAX_TREES}]`);
  if (!Number.isInteger(cfg.treeDepth) || cfg.treeDepth < 1 || cfg.treeDepth > MAX_TREE_DEPTH)
    fail(`--tree-depth must be an integer in [1,${MAX_TREE_DEPTH}]`);
  if (!(Number.isFinite(cfg.learningRate) && cfg.learningRate > 0 && cfg.learningRate <= 1))
    fail('--learning-rate must be in (0,1]');
  if (!Number.isInteger(cfg.minLeaf) || cfg.minLeaf < 1) fail('--min-leaf must be a positive integer');
  if (!(Number.isFinite(cfg.l2) && cfg.l2 >= 0)) fail('--l2 must be >= 0');
  if (!Number.isFinite(cfg.threshold)) fail('--threshold must be finite');
  if (!(Number.isFinite(cfg.burstWeight) && cfg.burstWeight >= 0)) fail('--burst-weight must be >= 0');
  if (!(Number.isFinite(cfg.hardExampleGamma) && cfg.hardExampleGamma >= 0)) fail('--hard-example-gamma must be >= 0');
  if (!(Number.isFinite(cfg.stabilityCp) && cfg.stabilityCp >= 0)) fail('--stability-cp must be >= 0');
  if (!(Number.isFinite(cfg.moveWeight) && cfg.moveWeight >= 0)) fail('--move-weight must be >= 0');
  if (!(Number.isFinite(cfg.stabilityWeight) && cfg.stabilityWeight >= 0)) fail('--stability-weight must be >= 0');
  if (!(cfg.moveWeight + cfg.stabilityWeight > 0)) fail('at least one label weight must be positive');
  if (!Number.isInteger(cfg.latencyIterations) || cfg.latencyIterations < 1 || cfg.latencyIterations > 1e8)
    fail('--latency-iterations must be a positive integer');
  if (!Number.isInteger(cfg.selfplayGames) || cfg.selfplayGames < 0) fail('--selfplay-games must be an integer >= 0');
  if (!Number.isInteger(cfg.selfplayDepth) || cfg.selfplayDepth < 1) fail('--selfplay-depth must be a positive integer');
  if (!Number.isInteger(cfg.selfplayPlies) || cfg.selfplayPlies < 1) fail('--selfplay-plies must be a positive integer');
  if (!Number.isInteger(cfg.selfplayStride) || cfg.selfplayStride < 1) fail('--selfplay-stride must be a positive integer');
  if (cfg.refDepth !== null && cfg.refDepth !== undefined) {
    if (cfg.budgetMode !== 'depth' || cfg.levels !== 1)
      fail('--ref-depth is only valid with --budget depth and --levels 1');
    if (!Number.isInteger(cfg.refDepth) || cfg.refDepth < 3) fail('--ref-depth must be an integer >= 3');
  }
  if (cfg.budgetMode === 'depth') {
    if (!Number.isInteger(cfg.depth) || cfg.depth < 2 || cfg.depth > 40) fail('--depth must be an integer in [2,40]');
    if (!Number.isInteger(cfg.extraDepth) || cfg.extraDepth < 1 || cfg.extraDepth > 30) fail('--extra-depth must be an integer in [1,30]');
  } else if (cfg.budgetMode === 'movetime') {
    if (!Number.isInteger(cfg.movetime) || cfg.movetime < 1 || cfg.movetime > 3600000) fail('--movetime must be a positive integer (ms)');
  } else if (cfg.budgetMode === 'nodes') {
    if (!Number.isInteger(cfg.nodes) || cfg.nodes < 1) fail('--nodes must be a positive integer');
  }
  const budgets = resolveBudgets(cfg);
  for (const w of budgets.windows) {
    if (!(w.extra > 0) || !(w.reference > w.burst) || !(w.burst > w.base))
      fail('budget tiers must strictly increase (increase --extra-depth/--ref-depth or base budget)');
  }
  return true;
}

// ---------------------------------------------------------------------------
// Pipeline
// ---------------------------------------------------------------------------
function countLabels(samples) {
  const out = {
    decisions: samples.length, moveImproved: 0, moveWorsened: 0, stabilityImproved: 0,
    stabilityWorsened: 0, shouldBurst: 0, shouldStop: 0, negativeBenefit: 0, zeroBenefit: 0,
    benefitSum: 0, meanBenefit: 0,
  };
  for (const s of samples) {
    const l = s.labels;
    if (l.moveSelection.improved) out.moveImproved++;
    if (l.moveSelection.worsened) out.moveWorsened++;
    if (l.stability.improved) out.stabilityImproved++;
    if (l.stability.worsened) out.stabilityWorsened++;
    if (l.shouldBurst) out.shouldBurst++; else out.shouldStop++;
    if (l.benefit < 0) out.negativeBenefit++; else if (l.benefit === 0) out.zeroBenefit++;
    out.benefitSum += l.benefit;
  }
  out.meanBenefit = out.decisions ? out.benefitSum / out.decisions : 0;
  return out;
}

function digestSearch(s) {
  return {
    bestMove: s.bestMove, score: s.score, scoreCp: s.scoreCp, depth: s.depth, nodes: s.nodes,
    timeMs: s.timeMs, wallMs: s.wallMs, pv: s.pv, summary: s.summary,
  };
}

// Main entry point. Performs real searches, trains, validates and writes --out/--report
// (and optional --data). Deterministic model bytes for the same engine, config and seed.
export async function runPipeline(inputConfig = {}) {
  const cfg = { ...defaultConfig(), ...inputConfig };
  if (!cfg.out) throw new Error('--out is required');
  if (!cfg.report) cfg.report = defaultReportPath(cfg.out);
  validateConfig(cfg);
  const outPath = resolve(cfg.out), reportPath = resolve(cfg.report);
  if (outPath === reportPath) throw new Error('--out and --report must be different files');
  const dataPath = cfg.data ? resolve(cfg.data) : null;
  const tStart = performance.now();
  const generatedAt = new Date().toISOString();

  const enginePath = resolve(cfg.engine);
  if (!existsSync(enginePath)) throw new Error('engine not found: ' + enginePath);
  const engineStat = statSync(enginePath);
  if (!engineStat.isFile() || engineStat.size === 0) throw new Error('engine is not a runnable non-empty file: ' + enginePath);
  const engineSha256 = sha256File(enginePath);
  const budgets = resolveBudgets(cfg);

  // Optional self-play positions first (so they are included when --positions is small).
  let selfPlayMs = 0;
  let selfPlayList = [];
  if (cfg.selfplayGames > 0) {
    const sp0 = performance.now();
    selfPlayList = await generateSelfPlayPositions({
      enginePath, games: cfg.selfplayGames, depth: cfg.selfplayDepth, maxPlies: cfg.selfplayPlies,
      stride: cfg.selfplayStride, seed: cfg.seed, threads: cfg.threads, hash: cfg.hash,
      timeoutMs: Math.max(cfg.timeoutMs, 30000),
    });
    selfPlayMs = performance.now() - sp0;
  }
  const pool = [];
  const seenFens = new Set();
  for (const p of [...selfPlayList, ...CATALOGUE.map((c) => ({ ...c, source: 'catalogue' }))]) {
    if (seenFens.has(p.fen)) continue;
    seenFens.add(p.fen);
    pool.push(p);
  }
  if (cfg.positions > pool.length) {
    throw new Error(`--positions ${cfg.positions} exceeds available position pool (${pool.length}); ` +
      'lower --positions or add --selfplay-games');
  }
  const selected = pool.slice(0, cfg.positions).map((p, i) => ({
    id: 'pos-' + String(i + 1).padStart(2, '0'), name: p.name, fen: p.fen, source: p.source || 'catalogue',
  }));
  const positions = splitPositions(selected, { seed: cfg.seed, trainFraction: cfg.trainFraction }).map((p) => {
    const ph = fenPhase(p.fen);
    return { ...p, phase: ph.phase, phaseBucket: ph.phaseBucket, material: ph.material };
  });

  // --- Real UCI telemetry ---------------------------------------------------
  const engine = new UciEngine(enginePath, { options: { Threads: cfg.threads, Hash: cfg.hash, MultiPV: 1 } });
  const engineInfo = { idName: null, idAuthor: null };
  const baseLine = engine._line.bind(engine);
  engine._line = function infoHook(line) {
    if (line.startsWith('id name ')) engineInfo.idName = line.slice(8).trim();
    else if (line.startsWith('id author ')) engineInfo.idAuthor = line.slice(9).trim();
    baseLine(line);
  };
  const telemetryStart = performance.now();
  let totalNodesSearched = 0, totalSearchWallMs = 0, totalSearchEngineTimeMs = 0, searchesPerformed = 0;
  try {
    await engine.init();
    for (const pos of positions) {
      pos.tiers = [];
      for (let ti = 0; ti < budgets.tiers.length; ti++) {
        const result = await searchWithTelemetry(engine, pos.fen, budgets.tiers[ti], {
          timeoutMs: cfg.timeoutMs, stabilityCp: cfg.stabilityCp,
        });
        result.tier = ti;
        result.label = 'tier-' + ti;
        pos.tiers.push(result);
        searchesPerformed++;
        totalNodesSearched += result.nodes;
        totalSearchWallMs += result.wallMs;
        if (Number.isFinite(result.timeMs)) totalSearchEngineTimeMs += result.timeMs;
      }
    }
  } finally { engine.quit(); }
  const telemetryMs = performance.now() - telemetryStart;

  // --- Decision rows: features (base only) + counterfactual labels ----------
  for (const pos of positions) {
    pos.decisions = [];
    for (let l = 0; l < budgets.levels; l++) {
      const w = budgets.windows[l];
      const base = pos.tiers[l], burst = pos.tiers[l + 1], reference = pos.tiers[l + 2];
      const budget = {
        mode: w.mode, base: w.base, burst: w.burst, reference: w.reference,
        extra: w.extra, permittedMax: w.permittedMax,
      };
      const features = contextFromBaseSearch({ phase: pos.phase, budget, base });
      const featureVector = extractFeatureVector(features);
      const labels = deriveLabels({
        base, burst, reference, moveWeight: cfg.moveWeight, stabilityWeight: cfg.stabilityWeight,
        stabilityCp: cfg.stabilityCp,
      });
      pos.decisions.push({
        id: `${pos.id}@w${l}`, positionId: pos.id, fen: pos.fen, window: l,
        phase: pos.phase, phaseBucket: pos.phaseBucket, split: pos.split, budgetMode: w.mode,
        baseTier: l, burstTier: l + 1, referenceTier: l + 2,
        budget, features, featureVector, labels,
      });
    }
  }
  const allSamples = flattenDecisions(positions);
  const trainSamples = allSamples.filter((s) => s.split === 'train');
  const heldOutSamples = allSamples.filter((s) => s.split === 'heldout');
  if (trainSamples.length === 0 || heldOutSamples.length === 0)
    throw new Error('train/held-out split produced an empty side');
  assertDisjointPositionSplit(trainSamples, heldOutSamples);
  const trainPositionIds = positions.filter((p) => p.split === 'train').map((p) => p.id);
  const heldOutPositionIds = positions.filter((p) => p.split === 'heldout').map((p) => p.id);

  // --- Train tiny deterministic GBDT on training positions only -------------
  const trainStart = performance.now();
  const clip = { min: -(cfg.moveWeight + cfg.stabilityWeight), max: cfg.moveWeight + cfg.stabilityWeight };
  const methodWeights = trainSamples.map((s) => s.labels.shouldBurst ? cfg.burstWeight : 1);
  const weightedTraining = methodWeights.some((w) => w !== 1) || cfg.hardExampleGamma > 0;
  const model = trainGbdtModel({
    X: trainSamples.map((s) => s.featureVector),
    y: trainSamples.map((s) => s.labels.benefit),
    clip, trees: cfg.trees, maxDepth: cfg.treeDepth, learningRate: cfg.learningRate,
    minSamplesLeaf: cfg.minLeaf, l2: cfg.l2, decisionThreshold: cfg.threshold,
    sampleWeights: weightedTraining ? methodWeights : null,
    hardExampleGamma: cfg.hardExampleGamma,
  });
  const trainingMs = performance.now() - trainStart;

  const labelsMeta = buildLabelsMetadata(cfg);
  const trainingSummary = {
    seed: cfg.seed, splitUnit: 'position', heldOutUsedForTraining: false, heldOutUsedForThresholdTuning: false,
    positions: {
      total: positions.length, train: trainPositionIds.length, heldout: heldOutPositionIds.length,
      trainIds: trainPositionIds, heldoutIds: heldOutPositionIds,
    },
    rows: { total: allSamples.length, train: trainSamples.length, heldout: heldOutSamples.length },
    labelCounts: { train: countLabels(trainSamples), heldout: countLabels(heldOutSamples) },
    budget: {
      mode: budgets.mode, levels: budgets.levels, tiers: budgets.tiers.map((t) => t.value),
      windows: budgets.windows.map((w) => ({
        window: w.window, base: w.base, burst: w.burst, reference: w.reference,
        extra: w.extra, permittedMax: w.permittedMax,
      })),
    },
    engine: { sha256: engineSha256, idName: engineInfo.idName, idAuthor: engineInfo.idAuthor },
    searchOptions: { Threads: cfg.threads, Hash: cfg.hash, MultiPV: 1 },
    phaseDefinition: LABEL_DEFINITIONS.phase,
    featureSchema: FEATURE_SCHEMA,
    features: [...FEATURE_NAMES],
    preprocessing: JSON.parse(JSON.stringify(PREPROCESSING)),
    trainingMethods: {
      hardExampleMining: { enabled: cfg.hardExampleGamma > 0, gamma: cfg.hardExampleGamma,
        priority: 'per-tree absolute residual, mean-normalised above base weight' },
      burstClassWeighting: { enabled: cfg.burstWeight !== 1, burstWeight: cfg.burstWeight,
        positives: trainSamples.filter((s) => s.labels.shouldBurst).length, rows: trainSamples.length },
      preSortedFeatures: true,
      heldOutUsedForTraining: false,
    },
  };

  // --- Held-out evaluation (position-disjoint rows; model is frozen) ---------
  const validationStart = performance.now();
  const heldOutEval = evaluateHeldOut(heldOutSamples, { model });
  const latency = measureDecisionLatency({ model }, heldOutSamples, { iterations: cfg.latencyIterations });
  const validationMs = performance.now() - validationStart;

  const heldOutForModel = { ...heldOutEval };
  delete heldOutForModel.predictions;
  heldOutForModel.basis = 'Position-disjoint held-out rows; model trained only on train positions; no threshold tuning on held-out. Elo is NOT measured.';
  const policy = buildPolicyPackage({
    model, labels: labelsMeta, budgetMode: budgets.mode, training: trainingSummary, heldOut: heldOutForModel,
  });
  const packageErrors = validatePolicy(policy);
  if (packageErrors.length) throw new Error('generated policy failed validation: ' + packageErrors.join('; '));
  const policyText = JSON.stringify(policy, null, 2) + '\n';
  const loadedPolicy = loadPolicy(policyText); // prove the exported bytes round-trip and validate

  // --- Report ----------------------------------------------------------------
  const totalMs = performance.now() - tStart;
  const cost = {
    mainSearchesPerformed: searchesPerformed,
    selfPlaySearchesExtra: selfPlayMs > 0 ? 'included in timings.selfPlayMs (not counted in mainSearchesPerformed)' : 'none',
    totalNodesSearched, totalSearchWallMs: roundTo(totalSearchWallMs, 3),
    totalSearchEngineTimeMs,
    timingsMs: {
      selfPlay: roundTo(selfPlayMs, 3), telemetry: roundTo(telemetryMs, 3),
      training: roundTo(trainingMs, 3), validation: roundTo(validationMs, 3), total: roundTo(totalMs, 3),
    },
    note: 'Telemetry cost includes all ladder tiers (base, burst and stronger reference) for every position, i.e. the offline counterfactual data-collection and evaluation cost. Deployment cost of each policy on held-out rows is in heldOut.fixedBase/fixedDeep/policy.',
  };
  const dataPathOut = dataPath ? resolve(cfg.data) : null;
  const artifacts = { model: outPath, report: reportPath, data: dataPathOut };
  const report = {
    schema: REPORT_SCHEMA,
    generatedAt,
    config: {
      ...cfg, engine: enginePath, out: outPath, report: reportPath, data: dataPathOut,
    },
    engine: {
      path: enginePath, sha256: engineSha256, idName: engineInfo.idName, idAuthor: engineInfo.idAuthor,
      options: { Threads: cfg.threads, Hash: cfg.hash, MultiPV: 1 },
      nodeVersion: process.version, platform: process.platform,
    },
    budget: {
      mode: budgets.mode, levels: budgets.levels, tiers: budgets.tiers,
      windows: budgets.windows.map((w) => ({
        window: w.window, base: w.base, burst: w.burst, reference: w.reference,
        extra: w.extra, permittedMax: w.permittedMax,
      })),
    },
    labels: { ...labelsMeta, definitions: LABEL_DEFINITIONS, labelCounts: {
      all: countLabels(allSamples), train: countLabels(trainSamples), heldout: countLabels(heldOutSamples),
    } },
    dataset: {
      positionCount: positions.length, decisionCount: allSamples.length,
      trainPositions: trainPositionIds.length, heldOutPositions: heldOutPositionIds.length,
      trainDecisions: trainSamples.length, heldOutDecisions: heldOutSamples.length,
      trainPositionIds, heldOutPositionIds,
      phaseCounts: positions.reduce((acc, p) => { acc[p.phaseBucket] = (acc[p.phaseBucket] || 0) + 1; return acc; }, {}),
      splitRule: 'Deterministic seeded Fisher-Yates shuffle over positions; first round(n*trainFraction) positions are train. Every row of a position stays on the same side.',
      features: [...FEATURE_NAMES],
    },
    telemetry: { positions },
    model: {
      type: model.type, target: model.target, loss: model.loss, featureSchema: FEATURE_SCHEMA,
      features: [...FEATURE_NAMES], baseScore: model.baseScore, learningRate: model.learningRate,
      treesUsed: model.trees.length, treeNodeCount: model.trees.reduce((n, t) => n + countNodes(t), 0),
      decisionThreshold: model.decisionThreshold, predictionClip: model.predictionClip,
      fallback: model.fallback, hyperparameters: model.hyperparameters,
      trainingPositions: trainPositionIds.length, trainingRows: trainSamples.length,
    },
    trainingMethods: trainingSummary.trainingMethods,
    heldOut: {
      ...heldOutEval,
      latency,
      metricDefinitions: {
        accuracy: '(tp+tn)/n with shouldBurst = benefit>0 as the label and policy action burst iff predictedBenefit>threshold',
        alwaysStopAccuracy: 'accuracy of always stopping at base: fraction of held-out rows with shouldBurst=false, (n-positives)/n',
        alwaysBurstAccuracy: 'accuracy of always taking the burst window: fraction of held-out rows with shouldBurst=true, positives/n',
        benefitCaptured: 'sum of true measured benefit over held-out rows where policy chose burst',
        fixedBase: 'fixed shallow policy: every row stops at its base budget',
        fixedDeep: 'fixed deep policy: every row takes the full permitted burst budget (same per-row cap as the policy)',
        oracle: 'hindsight: burst exactly on held-out rows with benefit>0',
        benefitRegretVsOracle: 'oracle.benefit - policy.benefitCaptured (benefit units, lower is better, >= 0)',
        costSavedNodesVsFixedDeep: 'fixedDeep.totalNodes - policy.totalNodes, summed over held-out decision rows',
        benefitAdvantageVsFixedDeep: 'policy.benefitCaptured - fixedDeep.benefit (EQUAL BUDGET CAP; policy captures this benefit at lower node cost when it skips non-positive rows)',
        benefitAdvantageVsFixedBase: 'policy.benefitCaptured - 0; extra nodes vs fixed base are policy.extraNodes',
        wastedBursts: 'bursts chosen where measured benefit <= 0 (wastedBurstNodes = their extra nodes)',
        missedBursts: 'rows with measured benefit > 0 where policy stopped (missedBenefit = their summed benefit)',
        note: 'Costs are summed per decision row (base nodes + extra nodes if bursting). Shared ladder tiers in the offline dataset are actual separate UCI searches with fresh state; deployment cost on held-out rows uses the measured per-tier node counts.',
      },
    },
    cost, fairness: FAIRNESS, limitations: LIMITATIONS, artifacts,
  };
  // attach held-out decisions to telemetry rows for convenience (full predictions already in heldOut.predictions)
  const heldPredictionById = new Map(heldOutEval.predictions.map((p) => [p.id, p]));
  for (const pos of positions) {
    for (const d of pos.decisions) {
      const pred = heldPredictionById.get(d.id);
      if (pred) d.heldOutPrediction = {
        predictedBenefit: pred.predictedBenefit, action: pred.action, realizedBenefit: pred.realizedBenefit,
        nodesUsed: pred.nodesUsed, correct: pred.correct, fallbackUsed: pred.fallbackUsed,
      };
    }
  }

  // Optional labeled JSONL dataset (digests: features, labels, budget, tier summaries).
  if (dataPathOut) {
    const rows = allSamples.map((s) => ({
      id: s.id, positionId: s.positionId, name: s.name, fen: s.fen, source: s.source, split: s.split,
      phase: s.phase, phaseBucket: s.phaseBucket, budgetMode: s.budgetMode, budget: s.budget,
      features: s.features, featureVector: s.featureVector, labels: s.labels,
      base: digestSearch(s.searches.base), burst: digestSearch(s.searches.burst),
      reference: digestSearch(s.searches.reference),
    }));
    writeTextAtomic(dataPathOut, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  }
  writeTextAtomic(reportPath, JSON.stringify(report, null, 2) + '\n');
  writeTextAtomic(outPath, policyText);

  return { policy: loadedPolicy, report, paths: artifacts, summary: summarizeResult(report) };
}

function countNodes(node) { return node.value !== undefined ? 1 : 1 + countNodes(node.left) + countNodes(node.right); }

export function summarizeResult(report) {
  const h = report.heldOut;
  return {
    positions: report.dataset.positionCount,
    decisions: report.dataset.decisionCount,
    trainPositions: report.dataset.trainPositions,
    heldOutPositions: report.dataset.heldOutPositions,
    trainRows: report.dataset.trainDecisions,
    heldOutRows: report.dataset.heldOutDecisions,
    trees: report.model.treesUsed,
    threshold: report.model.decisionThreshold,
    heldOut: {
      n: h.n, accuracy: h.accuracy, burstRate: h.burstRate, positives: h.positives,
      policyBenefit: h.policy.benefitCaptured, fixedDeepBenefit: h.fixedDeep.benefit,
      fixedBaseBenefit: h.fixedBase.benefit, oracleBenefit: h.oracle.benefit,
      benefitRegretVsOracle: h.benefitRegretVsOracle,
      policyNodes: h.policy.totalNodes, fixedDeepNodes: h.fixedDeep.totalNodes, fixedBaseNodes: h.fixedBase.totalNodes,
      costSavedNodesVsFixedDeep: h.costSavedNodesVsFixedDeep,
      costSavedFractionVsFixedDeep: h.costSavedFractionVsFixedDeep,
      benefitCaptureFractionOfFixedDeep: h.benefitCaptureFractionOfFixedDeep,
      meanDecisionMicros: h.latency.meanDecisionMicros,
    },
    timingsMs: report.cost.timingsMs,
    eloEstablished: false,
  };
}

export async function main(argv = process.argv.slice(2)) {
  let cfg;
  try { cfg = parseArgs(argv); }
  catch (e) { console.error('xenon: ' + e.message); console.error('Run with --help for usage.'); process.exitCode = 2; return; }
  if (cfg.help) { console.log(usage()); return; }
  const result = await runPipeline(cfg);
  if (!cfg.quiet) {
    const s = result.summary, h = s.heldOut;
    const pct = h.costSavedFractionVsFixedDeep === null ? 'n/a' : (100 * h.costSavedFractionVsFixedDeep).toFixed(1) + '%';
    console.log(`xenon: ${s.positions} positions, ${s.decisions} decision rows (${s.trainRows} train / ${s.heldOutRows} held-out); ` +
      `${s.trees} tree(s), threshold ${s.threshold}`);
    console.log(`xenon: held-out accuracy ${h.accuracy.toFixed(3)} (${h.n} rows, ${h.positives} positive, burst rate ${h.burstRate.toFixed(3)}); ` +
      `benefit policy ${h.policyBenefit.toFixed(3)} vs fixedDeep ${h.fixedDeepBenefit.toFixed(3)} vs fixedBase ${h.fixedBaseBenefit.toFixed(3)} vs oracle ${h.oracleBenefit.toFixed(3)}`);
    console.log(`xenon: held-out nodes policy ${h.policyNodes} vs fixedDeep ${h.fixedDeepNodes} (saved ${h.costSavedNodesVsFixedDeep}, ${pct}) vs fixedBase ${h.fixedBaseNodes}; ` +
      `mean decision ${h.meanDecisionMicros} us; total ${s.timingsMs.total} ms`);
    console.log('xenon: Elo strength NOT established (no policy-enabled match was run).');
    console.log(`xenon: model -> ${result.paths.model}`);
    console.log(`xenon: report -> ${result.paths.report}`);
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error('xenon: ' + (e && e.stack ? e.stack : e)); process.exitCode = 1; });
}
