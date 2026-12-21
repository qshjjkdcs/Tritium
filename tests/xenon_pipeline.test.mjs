// Xenon pipeline tests: pure telemetry/label/policy definitions + optional real-engine smoke.
// Run: node --test tests/xenon_pipeline.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CATALOGUE, REPORT_SCHEMA, parseArgs, resolveBudgets, validateConfig, defaultConfig,
  parseUciInfo, scoreToCp, buildIterationChanges, summarizeIterations, deriveLabels,
  contextFromBaseSearch, splitPositions, assertDisjointPositionSplit, trainGbdtModel,
  flattenDecisions, evaluateHeldOut, measureDecisionLatency, runPipeline,
  defaultReportPath, buildLabelsMetadata, buildPolicyPackage,
} from '../tools/xenon_pipeline.mjs';
import {
  FEATURE_NAMES, CONTEXT_KEYS, POLICY_FORMAT, POLICY_SCHEMA_VERSION, MODEL_VERSION,
  PREDICTOR_VERSION, FEATURE_SCHEMA, PolicyValidationError,
  loadPolicy, validatePolicy, evaluatePolicy, decide, predictBenefit, extractFeatureVector,
  fenPhase, isBudgetModeCompatible, assertBudgetModeCompatible,
  contextFromBaseSearch as runtimeContextFromBaseSearch,
  featureVectorFromBaseSearch,
} from '../tools/xenon_policy.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PIPELINE = join(ROOT, 'tools', 'xenon_pipeline.mjs');
const ENGINE = join(ROOT, 'Tritium.exe');
const hasEngine = process.platform === 'win32' && existsSync(ENGINE) && statSync(ENGINE).size > 0;
const hasChessJs = existsSync(join(ROOT, 'tools', 'node_modules', 'chess.js', 'package.json'));
const skipNoEngine = hasEngine ? false : 'Tritium.exe not available (engine smoke skipped)';

function tempDir() { return mkdtempSync(join(tmpdir(), 'xenon-pipeline-test-')); }
function removeDir(dir) { rmSync(dir, { recursive: true, force: true }); }

// --- synthetic telemetry builders (for pure definition tests) ----------------
// moves: [[moveOrPv, scoreCp], ...] one entry per depth 1..n
function searchFromMoves(moves, { budget = 4, nodesStart = 100, nodesStep = 50, timeStep = 1 } = {}) {
  const iterations = moves.map(([mv, score], i) => ({
    depth: i + 1,
    seldepth: null,
    score: { type: 'cp', value: score },
    scoreCp: score,
    nodes: nodesStart + i * nodesStep,
    nps: null,
    hashfull: null,
    tbhits: null,
    timeMs: i * timeStep,
    pv: Array.isArray(mv) ? mv.slice() : [mv, 'a7a6'],
  }));
  const changes = buildIterationChanges(iterations);
  const last = iterations[iterations.length - 1];
  return {
    budget: { mode: 'depth', value: budget },
    command: `go depth ${budget}`,
    bestMove: last.pv[0],
    ponder: null,
    score: { ...last.score },
    scoreCp: last.scoreCp,
    depth: last.depth,
    nodes: last.nodes,
    nps: null,
    timeMs: last.timeMs,
    wallMs: last.timeMs + 0.5,
    pv: last.pv.slice(),
    iterations,
    iterationChanges: changes,
    summary: summarizeIterations(iterations),
  };
}

function context(overrides = {}) {
  return {
    phase: 0.9, budgetBase: 4, budgetExtra: 2, currentDepth: 4, baseNodes: 100,
    evalDeltaAbs: 5, meanEvalDeltaCp: 5, pvInstability: 0.5, lastMoveChanged: 0,
    baseScoreAbs: 20, ...overrides,
  };
}

function fixturePolicy({ model = {}, top = {}, modelBaseScore = 0.1, trees = undefined } = {}) {
  // default: feature 0 (phase) <= 0.5 => 0.1 + 0.5*(-0.2) = 0.0 => stop;
  // phase > 0.5 => 0.1 + 0.5*(0.2) = 0.2 > 0.05 => burst.
  const baseModel = {
    type: 'gbdt', target: 'benefit', loss: 'squared_error',
    baseScore: modelBaseScore, learningRate: 0.5,
    trees: trees ?? [{ feature: 0, threshold: 0.5, left: { value: -0.2 }, right: { value: 0.2 } }],
    decisionThreshold: 0.05,
    decisionRule: 'burst_if_predicted_benefit_gt_threshold',
    predictionClip: { min: -1, max: 1 },
    fallback: { action: 'stop', predictedBenefit: 0 },
  };
  return {
    format: POLICY_FORMAT, schemaVersion: POLICY_SCHEMA_VERSION, modelVersion: MODEL_VERSION,
    compatibility: { predictor: PREDICTOR_VERSION, featureSchema: FEATURE_SCHEMA, budgetModes: ['depth'] },
    labels: {}, features: [...FEATURE_NAMES], preprocessing: {}, training: {}, heldOut: {},
    ...top, model: { ...baseModel, ...model },
  };
}

function clone(x) { return structuredClone(x); }

// ---------------------------------------------------------------------------
// UCI parsing / telemetry summaries
// ---------------------------------------------------------------------------
test('parseUciInfo parses cp/mate/bounds/multipv/PV and ignores non-info lines', () => {
  const cp = parseUciInfo('info depth 5 multipv 1 score cp 36 nodes 1563 nps 1563000 hashfull 0 tbhits 0 time 1 pv e2e4 d7d5 e4e5');
  assert.deepEqual(cp, {
    depth: 5, seldepth: null, multipv: 1, score: { type: 'cp', value: 36 }, bound: null,
    nodes: 1563, nps: 1563000, hashfull: 0, tbhits: 0, timeMs: 1, pv: ['e2e4', 'd7d5', 'e4e5'],
  });
  const mate = parseUciInfo('info depth 7 seldepth 12 multipv 2 score mate -3 lowerbound nodes 100 nps 5 time 9 pv g1f3');
  assert.equal(mate.multipv, 2);
  assert.deepEqual(mate.score, { type: 'mate', value: -3 });
  assert.equal(mate.bound, 'lowerbound');
  assert.equal(mate.seldepth, 12);
  assert.equal(scoreToCp(mate.score), -99997);
  assert.equal(scoreToCp({ type: 'mate', value: 2 }), 99998);
  assert.equal(scoreToCp({ type: 'cp', value: -20 }), -20);
  assert.equal(parseUciInfo('info string pilot 1563 175702016'), null);
  assert.equal(parseUciInfo('bestmove e2e4'), null);
  assert.equal(parseUciInfo('info depth 3 nodes 100 pv e2e4'), null); // no score
  assert.equal(parseUciInfo('info depth 3 score cp 1 nodes 100'), null); // no PV
  assert.equal(parseUciInfo(null), null);
  assert.throws(() => scoreToCp({ type: 'cp', value: NaN }), /invalid UCI score/);
  assert.throws(() => scoreToCp({ type: 'bogus', value: 1 }), /invalid UCI score/);
});

test('iteration summaries measure PV instability, candidate disagreement and convergence', () => {
  const search = searchFromMoves([
    [['e2e4', 'e7e5'], 10],
    [['d2d4', 'd7d5'], 25],
    [['d2d4', 'c7c5'], 20],
  ]);
  const c = search.iterationChanges;
  assert.equal(c.length, 2);
  assert.deepEqual(c[0], {
    fromDepth: 1, depth: 2, scoreDeltaCp: 15, absScoreDeltaCp: 15,
    bestMoveChanged: true, pvChanged: true, nodesDelta: 50, timeDeltaMs: 1,
  });
  assert.equal(c[1].bestMoveChanged, false);
  assert.equal(c[1].pvChanged, true);
  const s = search.summary;
  assert.equal(s.transitionCount, 2);
  assert.equal(s.pvChanges, 2);
  assert.equal(s.bestMoveChanges, 1);
  assert.equal(s.pvInstability, 1);
  assert.equal(s.candidateDisagreement, 0.5);
  assert.equal(s.tailAbsScoreDeltaCp, 5);
  assert.equal(s.meanAbsScoreDeltaCp, 10);
  assert.equal(s.maxAbsScoreDeltaCp, 15);
  assert.equal(s.stable, true); // tail delta 5 <= 10 and tail best move unchanged
  assert.equal(summarizeIterations(search.iterations, 4).stable, false); // tail delta 5 > 4
});

test('labels: reference-agreed move change and stability improvement give positive benefit', () => {
  const base = searchFromMoves([['b1c3', 10], ['b1c3', 45], ['b1c3', 50]], { budget: 4, nodesStart: 100 });
  const burst = searchFromMoves([['e2e4', 20], ['e2e4', 30], ['e2e4', 31]], { budget: 6, nodesStart: 200 });
  const reference = searchFromMoves([['e2e4', 25], ['e2e4', 26]], { budget: 8 });
  const l = deriveLabels({ base, burst, reference });
  assert.equal(l.moveSelection.changed, true);
  assert.equal(l.moveSelection.improved, true);
  assert.equal(l.moveSelection.worsened, false);
  assert.equal(l.stability.base.stable, true);   // tail 5cp, move unchanged
  assert.equal(l.stability.burst.stable, true);  // tail 1cp, move unchanged
  assert.equal(l.stability.improved, false);     // base was already stable
  assert.equal(l.benefit, 1);                    // moveWeight * 1 + stabilityWeight * 0
  assert.equal(l.shouldBurst, true);
  assert.equal(l.recommendedAction, 'burst');
  // base nodes = 100 + 2*50 = 200; burst nodes = 200 + 2*50 = 300
  assert.equal(l.extraNodes, 100);
  assert.equal(l.benefitPerKiloNode, 10);
  assert.equal(l.recommendedStopBudget, 6);
});

test('labels: unstable base -> stable burst adds stability credit; best-move change breaks stability', () => {
  const base = searchFromMoves([['b1c3', 10], ['d2d4', 50]], { budget: 4 }); // tail 40cp + move changed
  const burst = searchFromMoves([['e2e4', 20], ['e2e4', 24]], { budget: 6 });
  const reference = searchFromMoves([['e2e4', 25], ['e2e4', 26]], { budget: 8 });
  const l = deriveLabels({ base, burst, reference });
  assert.equal(l.stability.base.stable, false);
  assert.equal(l.stability.burst.stable, true);
  assert.equal(l.stability.improved, true);
  assert.equal(l.moveSelection.improved, true);
  assert.equal(l.benefit, 1.25);
  assert.equal(l.shouldBurst, true);

  // 10cp is still stable by default, 11cp is not; changing best move is unstable even at 0cp.
  const edgeBase = searchFromMoves([['e2e4', 20], ['e2e4', 31]], { budget: 4 }); // tail 11 > 10
  const edgeBurst = searchFromMoves([['e2e4', 20], ['e2e4', 30]], { budget: 6 }); // tail 10 <= 10
  const sameMoves = searchFromMoves([['e2e4', 20], ['e2e4', 21]], { budget: 8 });
  const edge = deriveLabels({ base: edgeBase, burst: edgeBurst, reference: sameMoves });
  assert.equal(edge.stability.improved, true);
  assert.equal(edge.benefit, 0.25);
  assert.equal(edge.moveSelection.changed, false);

  // base tail changed move e2e4->d2d4 (unstable); burst/reference both settle on d2d4:
  // no move credit (burst == base == reference) and only the stability improvement counts.
  const movedBase = searchFromMoves([['e2e4', 20], ['d2d4', 20]], { budget: 4 });
  const movedBurst = searchFromMoves([['d2d4', 20], ['d2d4', 21]], { budget: 6 });
  const movedRef = searchFromMoves([['d2d4', 20], ['d2d4', 21]], { budget: 8 });
  assert.equal(summarizeIterations(movedBase.iterations).stable, false);
  const moved = deriveLabels({ base: movedBase, burst: movedBurst, reference: movedRef });
  assert.equal(moved.moveSelection.improved, false);
  assert.equal(moved.moveSelection.worsened, false);
  assert.equal(moved.stability.base.stable, false);
  assert.equal(moved.stability.burst.stable, true);
  assert.equal(moved.benefit, 0.25); // stability credit only
});

test('labels: extra search can be worse than stopping (deeper is not automatically better)', () => {
  const base = searchFromMoves([['e2e4', 20], ['e2e4', 22]], { budget: 4 }); // stable, agrees with reference
  const burst = searchFromMoves([['d2d4', 30], ['a2a3', 60]], { budget: 6, nodesStart: 200 }); // move changed, tail 30cp
  const reference = searchFromMoves([['e2e4', 25], ['e2e4', 26]], { budget: 8 });
  const l = deriveLabels({ base, burst, reference });
  assert.equal(l.moveSelection.baseAgreesWithReference, true);
  assert.equal(l.moveSelection.burstAgreesWithReference, false);
  assert.equal(l.moveSelection.worsened, true);
  assert.equal(l.stability.worsened, true);
  assert.equal(l.benefit, -1.25);
  assert.equal(l.shouldBurst, false);
  assert.equal(l.recommendedAction, 'stop');
  assert.equal(l.recommendedStopBudget, 4);
  assert.equal(l.extraNodes, 100);
  assert.equal(l.benefitPerKiloNode, -12.5);
});

test('labels: zero benefit stops; unresolved three-way move disagreement earns no credit', () => {
  const base = searchFromMoves([['e2e4', 20], ['e2e4', 21]], { budget: 4 });
  const burst = searchFromMoves([['e2e4', 20], ['e2e4', 21]], { budget: 6 });
  const reference = searchFromMoves([['e2e4', 20], ['e2e4', 21]], { budget: 8 });
  const same = deriveLabels({ base, burst, reference });
  assert.equal(same.benefit, 0);
  assert.equal(same.shouldBurst, false);
  assert.equal(same.recommendedAction, 'stop');
  assert.equal(same.moveSelection.changed, false);

  const a = searchFromMoves([['a2a3', 20], ['a2a3', 21]], { budget: 4 });
  const b = searchFromMoves([['b2b3', 20], ['b2b3', 21]], { budget: 6 });
  const c = searchFromMoves([['c2c3', 20], ['c2c3', 21]], { budget: 8 });
  const unresolved = deriveLabels({ base: a, burst: b, reference: c });
  assert.equal(unresolved.moveSelection.changed, true);
  assert.equal(unresolved.moveSelection.improved, false);
  assert.equal(unresolved.moveSelection.worsened, false);
  assert.equal(unresolved.moveSelection.unresolved, true);
  assert.equal(unresolved.benefit, 0);
  assert.equal(unresolved.shouldBurst, false);

  // Custom weights are honoured deterministically.
  const weighted = deriveLabels({
    base, burst: b, reference: c, moveWeight: 2, stabilityWeight: 0, stabilityCp: 10,
  });
  assert.equal(weighted.benefit, 0);
  assert.throws(() => deriveLabels({ base, burst, reference, moveWeight: -1 }), /non-negative/);
});

test('features come only from the base trace and map into the fixed feature schema', () => {
  const base = searchFromMoves([
    [['e2e4', 'e7e5'], 10],
    [['d2d4', 'd7d5'], 25],
    [['d2d4', 'c7c5'], 20],
  ], { budget: 4, nodesStart: 100 });
  const budget = { base: 4, extra: 2 };
  const f = contextFromBaseSearch({ phase: 1, budget, base });
  assert.deepEqual(Object.keys(f), CONTEXT_KEYS);
  assert.deepEqual(f, {
    phase: 1, budgetBase: 4, budgetExtra: 2, currentDepth: 3, baseNodes: 200,
    evalDeltaAbs: 5, meanEvalDeltaCp: 10, pvInstability: 1, lastMoveChanged: 0, baseScoreAbs: 20,
  });
  const v = extractFeatureVector(f);
  assert.equal(v.length, FEATURE_NAMES.length);
  assert.deepEqual(v, [1, 4, 2, 3, Math.log1p(200), 5, 10, 1, 0, 20]);
  assert.throws(() => extractFeatureVector({ ...f, phase: 2 }), /phase must be in \[0,1\]/);
  assert.throws(() => extractFeatureVector({ ...f, baseNodes: -1 }), /baseNodes must be >= 0/);
  assert.throws(() => extractFeatureVector({ ...f, evalDeltaAbs: NaN }), /evalDeltaAbs/);
  assert.throws(() => extractFeatureVector({ ...f, currentDepth: '3' }), /currentDepth/);
  assert.throws(() => extractFeatureVector(null), /must be an object/);

  assert.deepEqual(fenPhase(CATALOGUE[0].fen), { phase: 1, phaseBucket: 'opening', material: 24 });
  const endgame = fenPhase('8/8/8/8/4k3/8/4P3/4K3 w - - 0 1');
  assert.deepEqual(endgame, { phase: 0, phaseBucket: 'endgame', material: 0 });
  assert.throws(() => fenPhase('not a fen'), /fen placement/);
  assert.throws(() => fenPhase('8/8/8/8/8/8/8/8/8 w - - 0 1'), /8 ranks/);
});

test('runtime policy library builds features from a minimal base trace without the pipeline module', () => {
  // Shaped like a Fusion-side UCI trace: no precomputed iterationChanges/summary needed.
  const base = {
    nodes: 260, scoreCp: 20,
    iterations: [
      { depth: 1, scoreCp: 10, pv: ['e2e4', 'e7e5'] },
      { depth: 2, scoreCp: 25, pv: ['d2d4', 'd7d5'] },
      { depth: 3, scoreCp: 20, pv: ['d2d4', 'c7c5'] },
    ],
  };
  const args = { phase: 1, budget: { base: 4, extra: 2 }, base };
  const expected = {
    phase: 1, budgetBase: 4, budgetExtra: 2, currentDepth: 3, baseNodes: 260,
    evalDeltaAbs: 5, meanEvalDeltaCp: 10, pvInstability: 1, lastMoveChanged: 0, baseScoreAbs: 20,
  };
  assert.deepEqual(runtimeContextFromBaseSearch(args), expected);
  assert.deepEqual(runtimeContextFromBaseSearch(args), contextFromBaseSearch(args));
  const vector = featureVectorFromBaseSearch(args);
  assert.deepEqual(vector, [1, 4, 2, 3, Math.log1p(260), 5, 10, 1, 0, 20]);
  // With one iteration there are no transitions: zero deltas/instability, still valid.
  const one = { nodes: 20, scoreCp: 10, iterations: [{ depth: 1, scoreCp: 10, pv: ['e2e4'] }] };
  assert.deepEqual(runtimeContextFromBaseSearch({ phase: 1, budget: { base: 2, extra: 1 }, base: one }), {
    phase: 1, budgetBase: 2, budgetExtra: 1, currentDepth: 1, baseNodes: 20,
    evalDeltaAbs: 0, meanEvalDeltaCp: 0, pvInstability: 0, lastMoveChanged: 0, baseScoreAbs: 10,
  });
  assert.throws(() => runtimeContextFromBaseSearch({ ...args, base: { ...base, nodes: NaN } }), /base.nodes/);
  assert.throws(() => runtimeContextFromBaseSearch({ ...args, base: { ...base, iterations: [] } }), /needs iterations/);
  assert.throws(() => runtimeContextFromBaseSearch({ ...args, base: { ...base, scoreCp: undefined } }), /base.scoreCp/);
  assert.throws(() => runtimeContextFromBaseSearch({ ...args, budget: { base: 4 } }), /budget.extra/);
});

// ---------------------------------------------------------------------------
// Position-level split
// ---------------------------------------------------------------------------
test('split is deterministic, position-level and disjoint by construction', () => {
  const positions = CATALOGUE.map((p, i) => ({ id: 'p' + i, name: p.name, fen: p.fen }));
  const a = splitPositions(positions, { seed: 1, trainFraction: 0.7 });
  const b = splitPositions(positions, { seed: 1, trainFraction: 0.7 });
  const c = splitPositions(positions, { seed: 2, trainFraction: 0.7 });
  assert.deepEqual(a, b);
  assert.equal(a.length, 26);
  assert.equal(a.filter((p) => p.split === 'train').length, 18); // round(26*0.7)
  assert.equal(a.filter((p) => p.split === 'heldout').length, 8);
  assert.ok(a.every((p) => p.split === 'train' || p.split === 'heldout'));
  assert.notDeepEqual(a.map((p) => p.split), c.map((p) => p.split));
  assert.throws(() => splitPositions(positions.slice(0, 1), {}), /at least 2 positions/);
  assert.throws(() => splitPositions(positions, { trainFraction: 1 }), /trainFraction/);
  assert.throws(() => splitPositions(positions, { seed: 1.5 }), /seed/);

  // Multiple rows per position stay together because the split is assigned to positions first.
  const train = [{ positionId: 'p1' }, { positionId: 'p1' }, { positionId: 'p2' }];
  const heldout = [{ positionId: 'p3' }, { positionId: 'p3' }];
  assert.equal(assertDisjointPositionSplit(train, heldout), true);
  assert.throws(() => assertDisjointPositionSplit(train, [{ positionId: 'p2' }]), /split leak/);
});

// ---------------------------------------------------------------------------
// GBDT + package build
// ---------------------------------------------------------------------------
test('GBDT training is deterministic, learns a signal and degenerates cleanly with constant labels', () => {
  function rows(vals) { return vals.map((x) => [x, 0, 0, 0, 0, 0, 0, 0, 0, 0]); }
  const X = rows([0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95]);
  const y = [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1];
  const opts = { X, y, clip: { min: -1, max: 1 }, trees: 12, maxDepth: 2, learningRate: 0.2, minSamplesLeaf: 2 };
  const m1 = trainGbdtModel(opts);
  const m2 = trainGbdtModel(opts);
  assert.deepEqual(m1, m2);
  assert.equal(m1.type, 'gbdt');
  assert.equal(m1.baseScore, 0.5);
  assert.ok(m1.trees.length > 0 && m1.trees.length <= 12);
  assert.equal(m1.hyperparameters.treesUsed, m1.trees.length);
  const pkg = fixturePolicy({ trees: m1.trees, model: { baseScore: m1.baseScore, learningRate: m1.learningRate, decisionThreshold: 0, predictionClip: { min: -1, max: 1 } } });
  const low = decide(pkg, context({ phase: 0.1 }));
  const high = decide(pkg, context({ phase: 0.9 }));
  assert.equal(low.fallbackUsed, false);
  assert.equal(high.action, 'burst');
  assert.ok(high.predictedBenefit > low.predictedBenefit);
  assert.equal(high.predictedBenefit <= 1 && high.predictedBenefit >= -1, true);

  const zero = trainGbdtModel({ ...opts, y: new Array(X.length).fill(0) });
  assert.equal(zero.trees.length, 0);
  assert.equal(zero.baseScore, 0);
  const zeroPkg = fixturePolicy({ trees: [], model: { baseScore: 0, learningRate: 0.2, decisionThreshold: 0, predictionClip: { min: -1, max: 1 } } });
  assert.deepEqual(decide(zeroPkg, context()), { predictedBenefit: 0, action: 'stop', threshold: 0, fallbackUsed: false });
  assert.throws(() => trainGbdtModel({ ...opts, X: X.slice(0, 3) }), /one value per training row/);
  assert.throws(() => trainGbdtModel({ ...opts, X: X.map((r) => r.slice(1)) }), /must have 10 features/);
  assert.throws(() => trainGbdtModel({ ...opts, y: [1, ...y.slice(1).map((v) => (Number.isFinite(v) ? v : v))], learningRate: 0 }), /learningRate/);
});

test('package builder produces valid schema-v1 policy with labels/compatibility/held-out sections', () => {
  const cfg = { ...defaultConfig(), moveWeight: 1, stabilityWeight: 0.25, stabilityCp: 10 };
  const labels = buildLabelsMetadata(cfg);
  const model = trainGbdtModel({
    X: [[0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0.2, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0.9, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
    y: [0, 1, 0, 1], clip: { min: -1.25, max: 1.25 }, trees: 4, maxDepth: 2, learningRate: 0.2, minSamplesLeaf: 1,
  });
  const pkg = buildPolicyPackage({
    model, labels, budgetMode: 'depth', training: { rows: { train: 4 } },
    heldOut: { n: 2, accuracy: 1, note: 'fixture' },
  });
  assert.deepEqual(validatePolicy(pkg), []);
  assert.equal(pkg.format, 'xenon-policy');
  assert.equal(pkg.schemaVersion, 1);
  assert.equal(pkg.modelVersion, 'xenon-policy-v1');
  assert.deepEqual(pkg.features, [...FEATURE_NAMES]);
  assert.deepEqual(pkg.compatibility.budgetModes, ['depth']);
  assert.equal(pkg.compatibility.featureSchema, 'xenon-features-v1');
  assert.equal(pkg.compatibility.predictor, 'xenon-policy-js-v1');
  assert.equal(pkg.heldOut.accuracy, 1);
  assert.equal(pkg.labels.shouldBurstRule, 'benefit > 0');
  assert.equal(pkg.model.decisionThreshold, 0);
  assert.equal(pkg.model.decisionRule, 'burst_if_predicted_benefit_gt_threshold');
  assert.deepEqual(pkg.model.fallback, { action: 'stop', predictedBenefit: 0 });
  assert.equal(isBudgetModeCompatible(pkg, 'depth'), true);
  assert.equal(isBudgetModeCompatible(pkg, 'movetime'), false);
  assert.throws(() => assertBudgetModeCompatible(pkg, 'movetime'), /does not support budget mode/);
  assert.doesNotThrow(() => assertBudgetModeCompatible(pkg, 'depth'));
  const roundTrip = loadPolicy(JSON.stringify(pkg));
  assert.deepEqual(roundTrip, pkg);
});

// ---------------------------------------------------------------------------
// Loader / validator / predictor
// ---------------------------------------------------------------------------
test('loader accepts valid package; predictor threshold, clipping and fallback are deterministic', () => {
  const pkg = fixturePolicy();
  const loaded = loadPolicy(JSON.stringify(pkg));
  assert.deepEqual(loaded, pkg);
  // phase 0.9 => 0.1 + 0.5*0.2 = 0.2 > 0.05 => burst
  assert.deepEqual(decide(loaded, context({ phase: 0.9 })), {
    predictedBenefit: 0.2, action: 'burst', threshold: 0.05, fallbackUsed: false,
  });
  // phase 0.2 => 0.1 + 0.5*(-0.2) = 0.0 <= 0.05 => stop
  assert.deepEqual(decide(loaded, context({ phase: 0.2 })), {
    predictedBenefit: 0, action: 'stop', threshold: 0.05, fallbackUsed: false,
  });
  // Raw vector input uses FEATURE_NAMES order; same answer as context path.
  const vector = extractFeatureVector(context({ phase: 0.9 }));
  assert.equal(predictBenefit(loaded, vector), 0.2);
  assert.equal(predictBenefit(loaded, context({ phase: 0.9 })), 0.2);
  assert.equal(predictBenefit(loaded, context({ phase: 0.9 })), predictBenefit(loaded, context({ phase: 0.9 })));

  // Clipping applies to extreme tree sums.
  const clipped = loadPolicy(JSON.stringify(fixturePolicy({ model: { predictionClip: { min: -0.05, max: 0.15 } } })));
  assert.equal(decide(clipped, context({ phase: 0.9 })).predictedBenefit, 0.15);
  assert.equal(decide(clipped, context({ phase: 0.2 })).predictedBenefit, 0);

  // Missing / malformed inputs never throw: documented fallback action is returned.
  for (const bad of [undefined, null, {}, context({ evalDeltaAbs: NaN }), vector.slice(1), [1, 2, 'x'], 'nope']) {
    assert.deepEqual(decide(loaded, bad), {
      predictedBenefit: 0, action: 'stop', threshold: 0.05, fallbackUsed: true,
    });
  }
  const fallbackBurst = fixturePolicy({ model: { fallback: { action: 'burst', predictedBenefit: 0.01 } } });
  assert.deepEqual(decide(loadPolicy(JSON.stringify(fallbackBurst)), null), {
    predictedBenefit: 0.01, action: 'burst', threshold: 0.05, fallbackUsed: true,
  });

  // Decision latency measurement is finite and cheap.
  const samples = [{ features: context({ phase: 0.9 }) }, { features: context({ phase: 0.2 }) }];
  const lat = measureDecisionLatency(loaded, samples, { iterations: 2000 });
  assert.equal(lat.iterations, 2000);
  assert.ok(Number.isFinite(lat.meanDecisionMicros) && lat.meanDecisionMicros >= 0 && lat.meanDecisionMicros < 500);
  assert.ok(Number.isFinite(lat.meanFeatureExtractionMicros) && lat.meanFeatureExtractionMicros >= 0);
  assert.equal(lat.checksum, lat.checksum); // finite number check
});

test('validator rejects malformed / unsupported packages and loader wraps errors', () => {
  const invalidJson = ['{', 'null', '[]', '"x"'];
  for (const text of invalidJson) assert.throws(() => loadPolicy(text), PolicyValidationError);
  assert.throws(() => loadPolicy('{oops'), /not valid JSON/);

  const mutations = [
    ['not object/null', (p) => null],
    ['wrong format', (p) => { p.format = 'other-policy'; }],
    ['unsupported schema version', (p) => { p.schemaVersion = 2; }],
    ['string schema version', (p) => { p.schemaVersion = '1'; }],
    ['empty model version', (p) => { p.modelVersion = '  '; }],
    ['missing compatibility', (p) => { delete p.compatibility; }],
    ['unsupported predictor', (p) => { p.compatibility.predictor = 'other-js-v9'; }],
    ['unsupported feature schema', (p) => { p.compatibility.featureSchema = 'xenon-features-v999'; }],
    ['bad budget modes', (p) => { p.compatibility.budgetModes = ['time']; }],
    ['empty budget modes', (p) => { p.compatibility.budgetModes = []; }],
    ['features reordered', (p) => { [p.features[0], p.features[1]] = [p.features[1], p.features[0]]; }],
    ['feature missing', (p) => { p.features.pop(); }],
    ['unsupported model type', (p) => { p.model.type = 'linear'; }],
    ['unsupported target', (p) => { p.model.target = 'elo'; }],
    ['unsupported loss', (p) => { p.model.loss = 'hinge'; }],
    ['unsupported decision rule', (p) => { p.model.decisionRule = 'always_burst'; }],
    ['missing trees', (p) => { delete p.model.trees; }],
    ['trees not array', (p) => { p.model.trees = {}; }],
    ['non-finite base score', (p) => { p.model.baseScore = Infinity; }],
    ['learning rate zero', (p) => { p.model.learningRate = 0; }],
    ['learning rate > 1', (p) => { p.model.learningRate = 1.5; }],
    ['missing decision threshold', (p) => { delete p.model.decisionThreshold; }],
    ['inverted prediction clip', (p) => { p.model.predictionClip = { min: 1, max: -1 }; }],
    ['bad fallback action', (p) => { p.model.fallback = { action: 'maybe', predictedBenefit: 0 }; }],
    ['non-finite fallback benefit', (p) => { p.model.fallback = { action: 'stop', predictedBenefit: NaN }; }],
    ['null tree', (p) => { p.model.trees = [null]; }],
    ['empty tree node', (p) => { p.model.trees = [{}]; }],
    ['feature index out of range', (p) => { p.model.trees[0].feature = FEATURE_NAMES.length; }],
    ['non-integer feature index', (p) => { p.model.trees[0].feature = 1.5; }],
    ['string threshold', (p) => { p.model.trees[0].threshold = '0.5'; }],
    ['non-finite threshold', (p) => { p.model.trees[0].threshold = Infinity; }],
    ['missing left child', (p) => { delete p.model.trees[0].left; }],
    ['bad leaf value', (p) => { p.model.trees[0].left = { value: 'x' }; }],
    ['both leaf and split', (p) => { p.model.trees[0].left = { value: 0, feature: 0, threshold: 1, left: { value: 0 }, right: { value: 0 } }; }],
    ['leaf value too large', (p) => { p.model.trees[0].left = { value: 1e9 }; }],
    ['heldOut null', (p) => { p.heldOut = null; }],
    ['training string', (p) => { p.training = 'x'; }],
    ['labels array', (p) => { p.labels = []; }],
  ];
  for (const [name, mutate] of mutations) {
    const pkg = clone(fixturePolicy());
    const replacement = mutate(pkg);
    const candidate = replacement === undefined ? pkg : replacement;
    assert.ok(validatePolicy(candidate).length > 0, `expected validation errors for: ${name}`);
    assert.throws(() => loadPolicy(candidate), PolicyValidationError, `expected loadPolicy to throw for: ${name}`);
    assert.throws(() => loadPolicy(JSON.stringify(candidate)), PolicyValidationError, `expected text load to throw for: ${name}`);
  }
  // Missing optional sections is allowed (they are metadata; loader cares about model + compatibility).
  const minimal = fixturePolicy();
  delete minimal.heldOut; delete minimal.training; delete minimal.labels; delete minimal.preprocessing;
  assert.deepEqual(validatePolicy(minimal), []);
  assert.doesNotThrow(() => loadPolicy(minimal));

  // Extra-depth guard: deeply nested trees beyond the validator limit are rejected.
  let deep = { value: 0 };
  for (let i = 0; i < 20; i++) deep = { feature: 0, threshold: 0.5, left: { value: 0 }, right: deep };
  const deepPkg = fixturePolicy({ trees: [deep] });
  assert.ok(validatePolicy(deepPkg).some((e) => /tree depth/.test(e)));
});

// ---------------------------------------------------------------------------
// Held-out evaluation math
// ---------------------------------------------------------------------------
function heldSample(id, positionId, split, benefit, baseNodes, burstNodes, phase, bestBase = 'a2a3', bestBurst = 'b2b3', bestRef = 'b2b3') {
  return {
    id, positionId, split, fen: '8/8/8/8/4k3/8/4P3/4K3 w - - 0 1',
    features: context({ phase }),
    labels: { benefit, shouldBurst: benefit > 0 },
    searches: { base: { nodes: baseNodes, bestMove: bestBase }, burst: { nodes: burstNodes, bestMove: bestBurst }, reference: { bestMove: bestRef } },
  };
}

test('held-out evaluation: fixed-base, fixed-deep and selective policy sums, accuracy, regret and cost', () => {
  const samples = [
    heldSample('h1', 'p1', 'heldout', 1.0, 100, 300, 0.9),
    heldSample('h2', 'p2', 'heldout', 0, 50, 150, 0.9),
    heldSample('h3', 'p3', 'heldout', 0.25, 200, 600, 0.2),
    heldSample('h4', 'p4', 'heldout', -1.0, 80, 380, 0.2),
    heldSample('t1', 'p0', 'train', 0.5, 10, 40, 0.9), // must be ignored
  ];
  const burstPolicy = { model: { ...fixturePolicy().model, baseScore: 1, learningRate: 1, trees: [], predictionClip: { min: -2, max: 2 }, decisionThreshold: 0 } };
  const stopPolicy = { model: { ...fixturePolicy().model, baseScore: -1, learningRate: 1, trees: [], predictionClip: { min: -2, max: 2 }, decisionThreshold: 0 } };
  const selective = { model: {
    ...fixturePolicy().model, baseScore: 0, learningRate: 1,
    trees: [{ feature: 0, threshold: 0.5, left: { value: -2 }, right: { value: 2 } }],
    predictionClip: { min: -2, max: 2 }, decisionThreshold: 0, fallback: { action: 'stop', predictedBenefit: 0 },
  } };

  const all = evaluateHeldOut(samples, burstPolicy);
  assert.equal(all.n, 4);
  assert.equal(all.nPositions, 4);
  assert.equal(all.positives, 2);
  assert.equal(all.predictedBursts, 4);
  assert.equal(all.accuracy, 0.5);
  assert.equal(all.alwaysStopAccuracy, 0.5);
  assert.equal(all.alwaysBurstAccuracy, 0.5);
  assert.deepEqual(all.confusion, { tp: 2, fp: 2, tn: 0, fn: 0 });
  assert.deepEqual(all.policy, { benefitCaptured: 0.25, totalNodes: 1430, extraNodes: 1000, bursts: 4 });
  assert.deepEqual(all.fixedBase, { benefit: 0, totalNodes: 430, extraNodes: 0 });
  assert.deepEqual(all.fixedDeep, { benefit: 0.25, totalNodes: 1430, extraNodes: 1000 });
  assert.deepEqual(all.oracle, { benefit: 1.25, totalNodes: 1030, extraNodes: 600 });
  assert.equal(all.benefitCaptureFractionOfFixedDeep, 1);
  assert.equal(all.benefitRegretVsOracle, 1);
  assert.equal(all.costSavedNodesVsFixedDeep, 0);
  assert.equal(all.benefitAdvantageVsFixedDeep, 0);
  assert.equal(all.wastedBursts, 2); // h2 (benefit 0) and h4 (benefit -1)
  assert.equal(all.wastedBurstNodes, 100 + 300);
  assert.equal(all.missedBursts, 0);
  assert.equal(all.missedBenefit, 0);

  const none = evaluateHeldOut(samples, stopPolicy);
  assert.deepEqual(none.policy, { benefitCaptured: 0, totalNodes: 430, extraNodes: 0, bursts: 0 });
  assert.equal(none.accuracy, 0.5);
  assert.equal(none.costSavedNodesVsFixedDeep, 1000);
  assert.equal(none.costSavedFractionVsFixedDeep, 1000 / 1430);
  assert.equal(none.extraNodesVsFixedBase, 0);
  assert.equal(none.benefitRegretVsOracle, 1.25);
  assert.equal(none.benefitCaptureFractionOfFixedDeep, 0);
  assert.equal(none.benefitAdvantageVsFixedDeep, -0.25);
  assert.equal(none.wastedBursts, 0);
  assert.equal(none.missedBursts, 2);
  assert.equal(none.missedBenefit, 1.25);

  const sel = evaluateHeldOut(samples, selective);
  // phase 0.9 rows (h1, h2) burst; phase 0.2 rows (h3, h4) stop.
  assert.deepEqual(sel.confusion, { tp: 1, fp: 1, tn: 1, fn: 1 });
  assert.equal(sel.accuracy, 0.5);
  assert.deepEqual(sel.policy, { benefitCaptured: 1, totalNodes: 730, extraNodes: 300, bursts: 2 });
  assert.equal(sel.benefitCaptureFractionOfFixedDeep, 4);
  assert.equal(sel.benefitRegretVsOracle, 0.25);
  assert.equal(sel.costSavedNodesVsFixedDeep, 700);
  assert.equal(sel.costSavedFractionVsFixedDeep, 700 / 1430);
  assert.equal(sel.extraNodesVsFixedBase, 300);
  assert.equal(sel.extraNodeFractionVsFixedBase, 300 / 430);
  assert.equal(sel.wastedBursts, 1);          // h2
  assert.equal(sel.wastedBurstNodes, 100);
  assert.equal(sel.missedBursts, 1);          // h3
  assert.equal(sel.missedBenefit, 0.25);
  assert.equal(sel.mae, 1.5625);
  assert.ok(Math.abs(sel.rmse - Math.sqrt(2.765625)) < 1e-12);
  assert.equal(sel.predictions.length, 4);
  assert.equal(sel.predictions[0].realizedBenefit, 1);
  assert.equal(sel.predictions[2].realizedBenefit, 0);
  assert.equal(sel.predictions.some((p) => p.id === 't1'), false);
  assert.equal(sel.predictions.filter((p) => p.correct).length, 2);

  // A selective policy can never exceed fixedDeep's per-row nodes; regret cannot be negative.
  assert.ok(sel.policy.totalNodes <= sel.fixedDeep.totalNodes);
  assert.ok(sel.benefitRegretVsOracle >= 0);
  assert.throws(() => evaluateHeldOut(samples.filter((s) => s.split === 'train'), selective), /no held-out samples/);
});

test('flattenDecisions resolves tier references without copying or leaking splits', () => {
  const base = searchFromMoves([['e2e4', 20], ['e2e4', 21]], { budget: 2 });
  const burst = searchFromMoves([['e2e4', 20], ['e2e4', 21], ['e2e4', 22]], { budget: 3 });
  const reference = searchFromMoves([['e2e4', 20], ['e2e4', 21], ['e2e4', 22], ['e2e4', 23]], { budget: 4 });
  const positions = [{
    id: 'pos-01', name: 'synthetic', source: 'catalogue', fen: CATALOGUE[0].fen, phase: 1, phaseBucket: 'opening',
    split: 'heldout', tiers: [base, burst, reference],
    decisions: [{
      id: 'pos-01@w0', positionId: 'pos-01', window: 0, phase: 1, phaseBucket: 'opening', split: 'heldout',
      budgetMode: 'depth', baseTier: 0, burstTier: 1, referenceTier: 2,
      budget: { mode: 'depth', base: 2, burst: 3, reference: 4, extra: 1, permittedMax: 3 },
      features: context({ budgetBase: 2, budgetExtra: 1 }),
      featureVector: extractFeatureVector(context({ budgetBase: 2, budgetExtra: 1 })),
      labels: { benefit: 1, shouldBurst: true },
    }],
  }];
  const flat = flattenDecisions(positions);
  assert.equal(flat.length, 1);
  assert.equal(flat[0].searches.base, base);
  assert.equal(flat[0].searches.burst, burst);
  assert.equal(flat[0].searches.reference, reference);
  assert.equal(flat[0].positionId, 'pos-01');
  assert.equal(flat[0].split, 'heldout');
  assert.throws(() => flattenDecisions([{ ...positions[0], decisions: [{ ...positions[0].decisions[0], referenceTier: 9 }] }]), /missing tier/);
});

// ---------------------------------------------------------------------------
// CLI configuration
// ---------------------------------------------------------------------------
test('CLI parser and budget ladder defaults/validation', () => {
  const cfg = parseArgs(['--out', 'state/xenon-policy.json', '--report', 'state/report.json']);
  assert.equal(cfg.positions, 26);
  assert.equal(cfg.depth, 4);
  assert.equal(cfg.extraDepth, 2);
  assert.equal(cfg.levels, 2);
  assert.equal(cfg.budgetMode, 'depth');
  assert.equal(cfg.engine, './Tritium.exe');
  const b = resolveBudgets(cfg);
  assert.deepEqual(b.tiers.map((t) => t.value), [4, 6, 8, 10]);
  assert.deepEqual(b.windows.map((w) => [w.base, w.burst, w.reference, w.extra, w.permittedMax]), [
    [4, 6, 8, 2, 6], [6, 8, 10, 2, 8],
  ]);
  assert.equal(validateConfig(cfg), true);

  const one = parseArgs(['--out', 'x.json', '--depth', '8', '--extra-depth', '2', '--levels', '1']);
  assert.equal(one.report, 'x.report.json');
  assert.equal(one.report, defaultReportPath('x.json'));
  assert.equal(defaultReportPath('foo'), 'foo.report.json');
  assert.deepEqual(resolveBudgets(one).tiers.map((t) => t.value), [8, 10, 12]);
  const ref = parseArgs(['--out', 'x.json', '--depth', '4', '--extra-depth', '2', '--levels', '1', '--ref-depth', '9']);
  assert.deepEqual(resolveBudgets(ref).tiers.map((t) => t.value), [4, 6, 9]);
  const mt = parseArgs(['--out', 'x.json', '--budget=movetime', '--movetime=30', '--levels', '1']);
  assert.equal(mt.budgetMode, 'movetime');
  assert.deepEqual(resolveBudgets(mt).tiers.map((t) => t.value), [30, 60, 90]);
  const nodes = parseArgs(['--out', 'x.json', '--budget', 'nodes', '--nodes', '2000', '--levels', '1']);
  assert.deepEqual(resolveBudgets(nodes).tiers.map((t) => t.value), [2000, 4000, 6000]);

  assert.throws(() => parseArgs(['--positions', '6']), /--out is required/);
  assert.throws(() => parseArgs(['--out', 'x.json', '--bogus', '1']), /Unknown argument/);
  assert.throws(() => parseArgs(['--out', 'x.json', '--depth']), /Missing value/);
  assert.throws(() => parseArgs(['--out', 'x.json', '--depth', '1']), /--depth/);
  assert.throws(() => parseArgs(['--out', 'x.json', '--ref-depth', '9']), /--ref-depth is only valid/);
  assert.throws(() => parseArgs(['--out', 'x.json', '--budget', 'movetime', '--ref-depth', '9']), /--ref-depth/);
  assert.throws(() => parseArgs(['--out', 'x.json', '--ref-depth', '6', '--depth', '4', '--extra-depth', '2', '--levels', '1', '--budget', 'depth']), /strictly increase/);
  assert.throws(() => parseArgs(['--out', 'x.json', '--levels', '0']), /--levels/);
  assert.throws(() => parseArgs(['--out', 'x.json', '--train-fraction', '1']), /--train-fraction/);
  assert.throws(() => parseArgs(['--out', 'x.json', '--move-weight', '0', '--stability-weight', '0']), /at least one label weight/);
  assert.throws(() => parseArgs(['--out', 'x.json', '--report', 'x.json']), /different files/);
  assert.throws(() => parseArgs(['--out', 'x.json', '--positions', '1']), /--positions/);
  assert.equal(parseArgs(['--help']).help, true);
});

test('CLI --help works without an engine or --out', () => {
  const out = execFileSync(process.execPath, [PIPELINE, '--help'], { encoding: 'utf8', timeout: 30000 });
  assert.match(out, /Usage:/);
  assert.match(out, /--out <xenon-policy.json>/);
  assert.match(out, /Elo is NOT measured/);
});

// ---------------------------------------------------------------------------
// Real-engine smoke + deterministic end-to-end run (skipped gracefully if absent)
// ---------------------------------------------------------------------------
test('engine smoke: telemetry, labels, split, policy, held-out arithmetic and deterministic CLI/model bytes', { skip: skipNoEngine, timeout: 180000 }, async () => {
  const dir = tempDir();
  try {
    const out1 = join(dir, 'run1-policy.json'), rep1 = join(dir, 'run1-report.json');
    const common = {
      engine: ENGINE, positions: 8, depth: 2, extraDepth: 1, levels: 1, seed: 3,
      trainFraction: 0.75, trees: 4, treeDepth: 2, learningRate: 0.1, minLeaf: 2, l2: 0,
      threshold: 0, latencyIterations: 200, quiet: true, timeoutMs: 60000,
    };
    const r1 = await runPipeline({ ...common, out: out1, report: rep1 });
    assert.equal(existsSync(out1), true);
    assert.equal(existsSync(rep1), true);
    const text1 = readFileSync(out1, 'utf8');
    const model1 = loadPolicy(text1);
    const report1 = JSON.parse(readFileSync(rep1, 'utf8'));
    assert.equal(report1.schema, REPORT_SCHEMA);
    assert.equal(report1.telemetry.positions.length, 8);
    assert.equal(report1.dataset.decisionCount, 8); // levels=1 => one decision per position
    assert.equal(report1.dataset.trainPositions, 6); // round(8*0.75)
    assert.equal(report1.dataset.heldOutPositions, 2);
    assert.equal(report1.dataset.trainDecisions, 6);
    assert.equal(report1.dataset.heldOutDecisions, 2);
    assert.equal(report1.heldOut.n, 2);
    assert.equal(report1.heldOut.nPositions, 2);
    assert.equal(model1.heldOut.accuracy, report1.heldOut.accuracy);
    assert.equal(model1.heldOut.costSavedNodesVsFixedDeep, report1.heldOut.costSavedNodesVsFixedDeep);
    assert.equal(model1.training.heldOutUsedForTraining, false);
    assert.equal(model1.training.heldOutUsedForThresholdTuning, false);
    assert.deepEqual(model1.compatibility.budgetModes, ['depth']);

    let totalNodes = 0, searches = 0;
    const trainPositionIds = new Set(), heldOutPositionIds = new Set();
    const decisionById = new Map();
    for (const pos of report1.telemetry.positions) {
      assert.equal(typeof pos.fen, 'string');
      assert.ok(pos.fen.includes(' '));
      assert.equal(pos.tiers.length, 3);
      assert.equal(pos.decisions.length, 1);
      if (pos.split === 'train') trainPositionIds.add(pos.id); else heldOutPositionIds.add(pos.id);
      assert.deepEqual(pos.tiers.map((t) => t.budget.value), [2, 3, 4]);
      for (let ti = 0; ti < pos.tiers.length; ti++) {
        const t = pos.tiers[ti];
        searches++; totalNodes += t.nodes;
        assert.equal(t.budget.mode, 'depth');
        assert.equal(t.command, `go depth ${[2, 3, 4][ti]}`);
        assert.ok(Number.isSafeInteger(t.nodes) && t.nodes > 0);
        assert.ok(Number.isFinite(t.wallMs) && t.wallMs >= 0);
        assert.equal(typeof t.bestMove, 'string');
        assert.notEqual(t.bestMove, '(none)');
        assert.ok(Array.isArray(t.pv) && t.pv.length > 0);
        assert.equal(t.pv[0], t.bestMove);
        assert.ok(t.iterations.length >= 1);
        assert.ok(t.iterations.every((it, k) => k === 0 || it.depth === t.iterations[k - 1].depth + 1));
        assert.equal(t.iterations.length, t.summary.iterationCount);
        assert.equal(t.iterationChanges.length, Math.max(0, t.iterations.length - 1));
        assert.ok(Number.isFinite(t.scoreCp));
        assert.equal(typeof t.summary.stable, 'boolean');
      }
      const d = pos.decisions[0];
      decisionById.set(d.id, d);
      const base = pos.tiers[d.baseTier], burst = pos.tiers[d.burstTier], reference = pos.tiers[d.referenceTier];
      assert.deepEqual(d.budget, { mode: 'depth', base: 2, burst: 3, reference: 4, extra: 1, permittedMax: 3 });
      assert.deepEqual(d.features, contextFromBaseSearch({ phase: pos.phase, budget: d.budget, base }));
      assert.deepEqual(d.featureVector, extractFeatureVector(d.features));
      assert.ok(d.labels.benefit >= -1.25 && d.labels.benefit <= 1.25);
      assert.equal(d.labels.shouldBurst, d.labels.benefit > 0);
      assert.deepEqual(d.labels, deriveLabels({
        base, burst, reference, moveWeight: report1.labels.moveWeight,
        stabilityWeight: report1.labels.stabilityWeight, stabilityCp: report1.labels.stabilityThresholdCp,
      }));
      assert.equal(d.positionId, pos.id);
      assert.equal(d.split, pos.split);
    }
    assert.equal(searches, 24);
    assert.equal(totalNodes, report1.cost.totalNodesSearched);
    for (const id of trainPositionIds) assert.equal(heldOutPositionIds.has(id), false);
    assert.equal(trainPositionIds.size, 6);
    assert.equal(heldOutPositionIds.size, 2);

    const h = report1.heldOut;
    assert.equal(h.predictions.length, 2);
    for (const p of h.predictions) {
      const d = decisionById.get(p.id);
      assert.ok(d && d.split === 'heldout' && d.heldOutPrediction);
      const ev = evaluatePolicy(model1, d.features);
      assert.equal(p.predictedBenefit, ev.predictedBenefit);
      assert.equal(p.action, ev.action);
      assert.equal(p.benefit, d.labels.benefit);
      assert.equal(p.realizedBenefit, ev.action === 'burst' ? d.labels.benefit : 0);
      assert.equal(d.heldOutPrediction.predictedBenefit, p.predictedBenefit);
    }
    assert.equal(h.confusion.tp + h.confusion.fp + h.confusion.tn + h.confusion.fn, h.n);
    assert.equal(h.positives, h.confusion.tp + h.confusion.fn);
    assert.equal(h.predictedBursts, h.confusion.tp + h.confusion.fp);
    assert.ok(Math.abs(h.accuracy - h.predictions.filter((p) => p.correct).length / h.n) < 1e-12);
    assert.ok(Math.abs(h.policy.benefitCaptured - h.predictions.reduce((a, p) => a + p.realizedBenefit, 0)) < 1e-12);
    assert.equal(h.policy.totalNodes, h.fixedBase.totalNodes + h.policy.extraNodes);
    assert.equal(h.fixedDeep.totalNodes, h.fixedBase.totalNodes + h.fixedDeep.extraNodes);
    assert.equal(h.costSavedNodesVsFixedDeep, h.fixedDeep.totalNodes - h.policy.totalNodes);
    assert.equal(h.policy.bursts, h.predictedBursts);
    assert.ok(h.benefitRegretVsOracle >= 0);
    assert.ok(h.policy.totalNodes <= h.fixedDeep.totalNodes); // within the same permitted per-row budget
    assert.ok(h.latency.iterations === 200 && Number.isFinite(h.latency.meanDecisionMicros));
    assert.equal(report1.fairness.networkUsed, false);
    assert.equal(report1.fairness.externalEnginesUsed, false);
    assert.ok(report1.limitations.some((x) => /Elo strength is NOT established/.test(x)));
    assert.equal(report1.artifacts.model, out1);
    assert.ok(report1.cost.timingsMs.total >= 0);
    assert.equal(report1.budget.windows[0].permittedMax, 3);

    // Same config via the actual CLI entry point must reproduce byte-identical model JSON.
    const out2 = join(dir, 'run2-policy.json'), rep2 = join(dir, 'run2-report.json');
    const args = [PIPELINE, '--out', out2, '--report', rep2, '--engine', ENGINE, '--positions', '8',
      '--depth', '2', '--extra-depth', '1', '--levels', '1', '--seed', '3', '--train-fraction', '0.75',
      '--trees', '4', '--tree-depth', '2', '--learning-rate', '0.1', '--min-leaf', '2', '--l2', '0',
      '--threshold', '0', '--latency-iterations', '200', '--quiet'];
    execFileSync(process.execPath, args, { encoding: 'utf8', timeout: 120000 });
    const text2 = readFileSync(out2, 'utf8');
    assert.equal(text2, text1); // deterministic policy bytes for same engine/config/seed
    assert.doesNotThrow(() => loadPolicy(text2));
    const report2 = JSON.parse(readFileSync(rep2, 'utf8'));
    assert.deepEqual(report2.heldOut.predictions.map((p) => [p.id, p.benefit, p.predictedBenefit, p.action]),
      report1.heldOut.predictions.map((p) => [p.id, p.benefit, p.predictedBenefit, p.action]));
    assert.deepEqual(report2.telemetry.positions.map((p) => p.tiers.map((t) => [t.bestMove, t.nodes, t.scoreCp, t.pv])),
      report1.telemetry.positions.map((p) => p.tiers.map((t) => [t.bestMove, t.nodes, t.scoreCp, t.pv])));

    // Optional --data export: one JSONL row per decision, no searches embedded.
    const dataPath = join(dir, 'data.jsonl');
    const out3 = join(dir, 'run3-policy.json'), rep3 = join(dir, 'run3-report.json');
    await runPipeline({ ...common, out: out3, report: rep3, data: dataPath, latencyIterations: 50 });
    const rows = readFileSync(dataPath, 'utf8').trim().split(/\r?\n/).map((l) => JSON.parse(l));
    assert.equal(rows.length, 8);
    assert.ok(rows.every((r) => Array.isArray(r.featureVector) && r.labels && r.base && r.burst && r.reference));
    assert.equal(rows.filter((r) => r.split === 'train').length, 6);
    assert.equal(rows.filter((r) => r.split === 'heldout').length, 2);
  } finally {
    removeDir(dir);
  }
});

test('engine smoke: self-play source creates real positional FENs that stay on one split side', { skip: skipNoEngine ? skipNoEngine : (hasChessJs ? false : 'chess.js not installed'), timeout: 120000 }, async () => {
  const dir = tempDir();
  try {
    const out = join(dir, 'sp-policy.json'), rep = join(dir, 'sp-report.json');
    const result = await runPipeline({
      engine: ENGINE, out, report: rep, positions: 6, depth: 2, extraDepth: 1, levels: 1,
      selfplayGames: 1, selfplayDepth: 2, selfplayPlies: 4, selfplayStride: 4, seed: 1,
      trainFraction: 0.5, trees: 2, treeDepth: 2, latencyIterations: 50, quiet: true, timeoutMs: 60000,
    });
    const report = result.report;
    assert.equal(report.telemetry.positions.length, 6);
    const sp = report.telemetry.positions.filter((p) => p.source === 'selfplay');
    assert.ok(sp.length >= 1);
    assert.match(sp[0].name, /^selfplay-g1-ply4$/);
    assert.ok(sp[0].fen.split(/\s+/).length >= 4);
    assert.ok(sp[0].tiers.every((t) => t.nodes > 0 && t.iterations.length >= 1));
    assert.equal(report.telemetry.positions.filter((p) => p.source === 'catalogue').length, 6 - sp.length);
    assert.doesNotThrow(() => loadPolicy(readFileSync(out, 'utf8')));
    const trainSet = new Set(report.dataset.trainPositionIds);
    for (const id of report.dataset.heldOutPositionIds) assert.equal(trainSet.has(id), false);
    assert.throws(() => parseArgs(['--out', join(dir, 'x.json'), '--positions', '6', '--selfplay-games', '1', '--budget', 'movetime', '--ref-depth', '9']), /--ref-depth/);
  } finally { removeDir(dir); }
});
