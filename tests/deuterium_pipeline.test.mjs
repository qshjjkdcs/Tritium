// Deuterium v2 pipeline tests (node:test, built-ins only; no network).
// Run: node --test tests/deuterium_pipeline.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  FEATURE_INDEX, FEATURE_NAMES, NUM_FEATURES, CATEGORIES, MODEL_SCHEMA, MODEL_SCHEMA_VERSION,
  PROFILE_SCHEMA, PROFILE_SCHEMA_VERSION,
} from '../tools/deuterium_schema.mjs';
import { makeRng, softmax, argmax, sha256Hex } from '../tools/deuterium_util.mjs';
import { initialState, generateLegalMoves, parseFen, parseSanMove, moveToUci, moveToSan, applyMove, toFen } from '../tools/deuterium_chess.mjs';
import { parsePgnGames, parseMovetext, buildRealRowsFromPgns, splitRowsByGroup, countLabels } from '../tools/deuterium_dataset.mjs';
import { generateSimulatedRows, generateSimulatedCalibrationGames } from '../tools/deuterium_simulated.mjs';
import { trainGbdt, predictGbdtProbabilities, computeClassifierMetrics } from '../tools/deuterium_gbdt.mjs';
import { validateModelPackage, assertValidModelPackage, loadDeuteriumModel } from '../tools/deuterium_model.mjs';
import {
  GlickoSkillEstimator, createPlayerProfile, validatePlayerProfile, assertValidPlayerProfile,
  updateProfileWithGame, buildProfilesFromCalibrationGames,
} from '../tools/deuterium_skill.mjs';
import {
  runTrainingPipeline, fetchLichessPgn, parseArgv, TRAIN_DEFAULTS,
} from '../tools/deuterium_pipeline.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const CLI = join(ROOT, 'tools', 'deuterium_pipeline.mjs');

// Tiny hand-written real-PGN fixture (NOT training data for the shipped model). Games are
// legal; the first contains a clear queen blunder and an early queen sortie, the second a
// harmless variation and clock comments, the fourth a missing Black rating.
const FIXTURE_PGN = `[Event "Deuterium test 1"]
[Site "local-test"]
[GameId "test-game-1"]
[White "Alice"]
[Black "Bob"]
[Result "0-1"]
[WhiteElo "1500"]
[BlackElo "1500"]
[TimeControl "300+0"]
[Variant "Standard"]

1. e4 { [%clk 0:05:00] } 1... e5 { [%clk 0:05:00] } 2. Qh5 { [%clk 0:04:50] } 2... Nc6 { [%clk 0:04:52] } 3. Qxe5+ { [%clk 0:04:40] } 3... Nxe5 { [%clk 0:04:45] } 4. Nf3 { [%clk 0:04:30] } 4... Nxf3+ { [%clk 0:04:30] } 5. gxf3 { [%clk 0:04:20] } 5... Qh4 { [%clk 0:04:00] } 0-1

[Event "Deuterium test 2"]
[Site "local-test"]
[GameId "test-game-2"]
[White "Carol"]
[Black "Dan"]
[Result "1/2-1/2"]
[WhiteElo "1600"]
[BlackElo "1550"]
[TimeControl "600+5"]
[Variant "Standard"]

1. e4 { [%clk 0:10:00] } 1... e5 { [%clk 0:10:00] } 2. Nf3 { [%clk 0:09:55] } 2... Nc6 { [%clk 0:09:50] } 3. Bc4 { [%clk 0:09:40] } 3... Bc5 { [%clk 0:09:35] } 4. c3 (4. d3 Nf6) 4... Nf6 { [%clk 0:09:20] } 5. d4 { [%clk 0:09:10] } 5... exd4 { [%clk 0:09:05] } 6. cxd4 { [%clk 0:09:00] } 6... Bb4+ { [%clk 0:08:55] } 7. Nc3 { [%clk 0:08:45] } 7... Nxe4 { [%clk 0:08:30] } 8. O-O { [%clk 0:08:20] } 8... Bxc3 { [%clk 0:08:10] } 9. bxc3 d5 10. Bb5 O-O 1/2-1/2

[Event "Deuterium test 3"]
[Site "local-test"]
[GameId "test-game-3"]
[White "Erin"]
[Black "Finn"]
[Result "1-0"]
[WhiteElo "1700"]
[BlackElo "1650"]
[TimeControl "180+0"]
[Variant "Standard"]

1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 1-0

[Event "Deuterium test 4"]
[Site "local-test"]
[GameId "test-game-4"]
[White "Eve"]
[Black "Frank"]
[Result "1-0"]
[WhiteElo "1400"]
[BlackElo "?"]
[TimeControl "60+0"]
[Variant "Standard"]

1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 5. e3 O-O 6. Nf3 h6 7. Bh4 b6 8. cxd5 Nxd5 1-0
`;

const fixtureSources = () => [{ name: 'fixture.pgn', text: FIXTURE_PGN }];
let cachedFixture = null;
function mixedFixture() {
  if (!cachedFixture) {
    const result = runTrainingPipeline({
      pgnSources: fixtureSources(), simulatedRows: 480, seed: 20261221, rounds: 8, maxDepth: 2,
      version: 'deuterium-model-test-2', sourceDescription: 'Tiny test fixture only',
    });
    cachedFixture = result;
  }
  return cachedFixture;
}

test('chess rules: perft, SAN/castling/pawn-capture disambiguation, FEN round-trip', () => {
  const perft1 = (state, depth) => {
    const moves = generateLegalMoves(state);
    if (depth === 1) return moves.length;
    let n = 0;
    for (const m of moves) n += perft1(applyMove(state, m), depth - 1);
    return n;
  };
  assert.equal(perft1(initialState(), 1), 20);
  assert.equal(perft1(initialState(), 2), 400);
  assert.equal(perft1(initialState(), 3), 8902);
  const kiwipete = parseFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
  assert.equal(perft1(kiwipete, 1), 48);
  assert.equal(perft1(kiwipete, 2), 2039);
  const start = initialState();
  assert.equal(toFen(start), 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  const e4 = parseSanMove(start, 'e4');
  assert.equal(moveToUci(e4), 'e2e4');
  assert.equal(moveToSan(start, e4), 'e4');
  const afterE4 = applyMove(start, e4);
  assert.equal(moveToUci(parseSanMove(afterE4, 'e5')), 'e7e5');
  // 'bxa6' must be parsed as a pawn capture (lowercase b = file), not a bishop move.
  const pawnCaptureState = parseFen('rn3kn1/p3p2r/b1p3q1/1PPp2N1/1P3p1P/3B1PPR/3P4/1RBK2N1 w - - 3 24');
  const bxa6 = parseSanMove(pawnCaptureState, 'bxa6');
  assert.ok(bxa6);
  assert.equal(moveToUci(bxa6), 'b5a6');
  // Castling is parsed and applied (king + rook move).
  const castleState = parseFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  const oo = parseSanMove(castleState, 'O-O');
  assert.ok(oo);
  assert.equal(oo.flags, 'k');
  const castled = applyMove(castleState, oo);
  assert.equal(toFen(castled).split(' ')[0], 'r3k2r/8/8/8/8/8/8/R4RK1');
  assert.ok(parseSanMove(castleState, '0-0-0'));
});

test('PGN fixture import: heuristic labels, clocks, provenance and split guard', () => {
  const games = parsePgnGames(FIXTURE_PGN);
  assert.equal(games.length, 4);
  assert.deepEqual(games.map((g) => g.headers.GameId), ['test-game-1', 'test-game-2', 'test-game-3', 'test-game-4']);
  assert.equal(games[1].moves.length, 20); // variation "(4. d3 Nf6)" skipped
  assert.equal(games[1].moves[0].clockSeconds, 600);
  assert.equal(games[1].moves[2].clockSeconds, 595);
  assert.equal(parseMovetext('1. e4 e5 2. Nf3 Nc6 1-0').moves.length, 4);

  const imp = buildRealRowsFromPgns(fixtureSources());
  assert.equal(imp.summary.gamesUsed, 4);
  assert.equal(imp.summary.illegalMoves, 0);
  assert.equal(imp.rows.length, games.reduce((sum, g) => sum + g.moves.length, 0));
  assert.ok(imp.summary.labelCounts.tactical > 0);
  assert.ok(imp.summary.labelCounts.opening > 0);

  for (const row of imp.rows) {
    assert.equal(row.provenance, 'real-human-pgn');
    assert.equal(row.isSimulated, false);
    assert.equal(row.features.length, NUM_FEATURES);
    assert.ok(row.features.every(Number.isFinite));
    assert.equal(CATEGORIES[row.label], row.labelName);
    const e = row.evidence;
    if (row.labelName === 'tactical') assert.ok(e.tacticalLossCp >= 100);
    else if (row.labelName === 'opening') assert.ok(row.meta.phase === 'opening' && e.openingViolations.length > 0 && e.tacticalLossCp < 100);
    else if (row.labelName === 'positional') assert.ok(row.meta.phase !== 'opening' && e.positionDeltaCp >= 20 && e.tacticalLossCp < 100);
    else assert.ok(e.tacticalLossCp < 100);
  }
  const game1 = imp.rows.filter((r) => r.gameId === 'test-game-1');
  const qxe5 = game1.find((r) => r.san === 'Qxe5+');
  assert.equal(qxe5.labelName, 'tactical');
  assert.ok(qxe5.evidence.tacticalLossCp >= 900);
  assert.equal(qxe5.evidence.replySan, 'Nxe5');
  const qh5 = game1.find((r) => r.san === 'Qh5');
  assert.equal(qh5.labelName, 'opening');
  assert.ok(qh5.evidence.openingViolations.includes('queen-early'));
  // Clock-derived features for game 1, white's 2.Qh5 (clock 290 of 300s, previous own 300).
  assert.equal(qh5.features[FEATURE_INDEX.hasClock], 1);
  assert.ok(Math.abs(qh5.features[FEATURE_INDEX.timeLeftFraction] - 290 / 300) < 1e-9);
  assert.ok(Math.abs(qh5.features[FEATURE_INDEX.timeSpentFraction] - 10 / 300) < 1e-9);
  // Castling row exists and has isCastle=1 (game 2, 8.O-O).
  const castleRow = imp.rows.find((r) => r.gameId === 'test-game-2' && r.uci === 'e1g1');
  assert.ok(castleRow);
  assert.equal(castleRow.features[FEATURE_INDEX.isCastle], 1);
  // Missing BlackElo "?" makes the Black rows rating-missing, with neutral rating features.
  const missing = imp.rows.filter((r) => r.mover === 'black' && r.gameId === 'test-game-4');
  assert.ok(missing.length > 0);
  for (const row of missing) {
    assert.equal(row.meta.rating, null);
    assert.equal(row.features[FEATURE_INDEX.ratingMissing], 1);
    assert.equal(row.features[FEATURE_INDEX.ratingNorm], 0);
    assert.equal(row.features[FEATURE_INDEX.ratingDiffNorm], 0);
  }
  // Group-aware split never splits a game; fewer than two groups is rejected.
  assert.throws(() => splitRowsByGroup(imp.rows.filter((r) => r.gameId === 'test-game-1'), { valFraction: 0.2 }), /at least two groups/);
  const split = splitRowsByGroup(imp.rows, { valFraction: 0.25, seed: 7 });
  assert.equal(new Set(split.rows.map((r) => r.groupId)).size, 4);
  for (const gameId of new Set(imp.rows.map((r) => r.gameId))) {
    assert.equal(new Set(split.rows.filter((r) => r.gameId === gameId).map((r) => r.split)).size, 1);
  }
  assert.deepEqual(split.summary.valGroupKeys.concat(split.summary.trainGroupKeys).sort(), ['real:test-game-1', 'real:test-game-2', 'real:test-game-3', 'real:test-game-4']);
  assert.equal(split.summary.valGroups + split.summary.trainGroups, 4);
});

test('simulated rows: clearly flagged, deterministic, and different seeds differ', () => {
  const a = generateSimulatedRows({ count: 300, seed: 1234 });
  const b = generateSimulatedRows({ count: 300, seed: 1234 });
  const c = generateSimulatedRows({ count: 300, seed: 1235 });
  assert.equal(a.rows.length, 300);
  assert.deepEqual(a.rows, b.rows);
  assert.notDeepEqual(a.rows.map((r) => r.label), c.rows.map((r) => r.label));
  for (const row of a.rows) {
    assert.equal(row.isSimulated, true);
    assert.equal(row.provenance, 'simulated-calibration');
    assert.equal(row.features.length, NUM_FEATURES);
    assert.ok(row.features.every(Number.isFinite));
    assert.ok(['none', 'tactical', 'positional', 'opening'].includes(row.labelName));
    assert.match(row.source.generator, /deuterium_simulated/);
  }
  const simGames = generateSimulatedCalibrationGames({ seed: 99 });
  assert.ok(simGames.length > 20);
  assert.ok(simGames.every((g) => g.simulated === true && g.source.includes('deuterium_simulated')));
});

test('GBDT learns a separable 4-class pattern deterministically and metrics match', () => {
  const rng = makeRng(11);
  const rows = [];
  for (let i = 0; i < 480; i++) {
    const a = rng(), b = rng(), c = rng(), d = rng();
    const label = a > 0.55 ? 0 : b > 0.6 ? 1 : c > 0.5 ? 2 : 3;
    rows.push({ features: [a, b, c, d, a * b], label, weight: 1 });
  }
  const opts = { numClasses: 4, rounds: 14, maxDepth: 2, learningRate: 0.2, minSamplesLeaf: 4, seed: 5 };
  const m1 = trainGbdt({ rows, ...opts });
  const m2 = trainGbdt({ rows, ...opts });
  assert.deepEqual(m1, m2);
  assert.equal(m1.trees.length, 14 * 4);
  assert.equal(m1.baseScores.length, 4);
  assert.ok(m1.trees.every((t) => t.nodes.every((n) => n.value === undefined || Number.isFinite(n.value))));
  const metrics = computeClassifierMetrics(rows, (x) => predictGbdtProbabilities(m1, x), CATEGORIES);
  assert.ok(metrics.accuracy > 0.9, `expected toy accuracy > 0.9, got ${metrics.accuracy}`);
  assert.ok(metrics.logLoss < 0.5);
  assert.equal(metrics.baseline.uniformLogLoss, 1.386294);
  assert.equal(metrics.rows, rows.length);
  assert.equal(metrics.confusionMatrix.flat().reduce((x, y) => x + y, 0), rows.length);
  // deterministic predictions / valid probability vectors
  const p = predictGbdtProbabilities(m1, [0.9, 0.1, 0.1, 0.5, 0.09]);
  assert.equal(p.length, 4);
  assert.ok(Math.abs(p.reduce((x, y) => x + y, 0) - 1) < 1e-12);
  assert.equal(argmax(p), 0);
  const q = predictGbdtProbabilities(m1, [0.1, 0.9, 0.1, 0.5, 0.09]);
  assert.equal(argmax(q), 1);
  assert.deepEqual(p, predictGbdtProbabilities(m1, [0.9, 0.1, 0.1, 0.5, 0.09]));
  // Row weight must influence training (sim weight plumbing).
  const weighted = trainGbdt({ rows: rows.map((r, i) => ({ ...r, weight: i % 2 ? 0.01 : 1 })), ...opts });
  assert.notDeepEqual(weighted.trees, m1.trees);
});

test('mixed pipeline: explicit provenance, grouped real holdout, weights, and measurable validation', () => {
  const result = mixedFixture();
  const pkg = result.package;
  const imp = buildRealRowsFromPgns(fixtureSources());
  assert.equal(pkg.schema, MODEL_SCHEMA);
  assert.equal(pkg.schemaVersion, MODEL_SCHEMA_VERSION);
  assert.equal(pkg.modelType, 'softmax-gbdt');
  assert.deepEqual(pkg.categories, CATEGORIES);
  assert.deepEqual(pkg.featureDefs.map((f) => f.name), FEATURE_NAMES);
  assert.equal(pkg.featureDefs.length, NUM_FEATURES);
  assert.ok(pkg.featureDefs.every((f) => ['pre-move', 'actual-move'].includes(f.availability)));

  assert.equal(pkg.provenance.kind, 'mixed-real-human-and-simulated');
  assert.equal(pkg.provenance.realDataIncluded, true);
  assert.equal(pkg.provenance.realRows, imp.rows.length);
  assert.equal(pkg.provenance.simulatedRows, 480);
  assert.equal(pkg.provenance.real.present, true);
  assert.equal(pkg.provenance.simulated.present, true);
  assert.equal(pkg.provenance.labels.kind, 'heuristic');
  assert.equal(pkg.provenance.labels.teacherEngineUsed, false);
  assert.equal(pkg.provenance.simulated.policyVersion, 'sim-policy-v1');
  assert.match(pkg.provenance.simulated.note, /SIMULATED/);

  // Row-level flags survive into the exported rows; weights differ by provenance.
  const realRows = result.rows.filter((r) => r.provenance === 'real-human-pgn');
  const simRows = result.rows.filter((r) => r.provenance === 'simulated-calibration');
  assert.equal(realRows.length, imp.rows.length);
  assert.equal(simRows.length, 480);
  assert.ok(realRows.every((r) => r.isSimulated === false && r.weight === 1));
  assert.ok(simRows.every((r) => r.isSimulated === true && r.weight === 0.5));

  // Grouped-by-game split: no game appears on both sides; only the holdout is validated.
  const v = pkg.validation;
  assert.equal(v.primary, 'real');
  assert.equal(v.real.rows, realRows.filter((r) => r.split === 'validation').length);
  assert.equal(v.simulated.rows, simRows.filter((r) => r.split === 'validation').length);
  assert.equal(v.real.rows + v.simulated.rows, v.split.real.valRows + v.split.simulated.valRows);
  assert.equal(v.split.real.trainRows + v.split.real.valRows, imp.rows.length);
  assert.equal(v.split.real.trainGroups + v.split.real.valGroups, 4);
  const valRealKeys = new Set(v.split.real.valGroupKeys);
  const trainRealKeys = new Set(v.split.real.trainGroupKeys);
  assert.ok(valRealKeys.size > 0 && trainRealKeys.size > 0);
  for (const key of valRealKeys) { assert.match(key, /^real:/); assert.ok(!trainRealKeys.has(key)); }
  assert.ok(realRows.filter((r) => r.split === 'validation').every((r) => valRealKeys.has(r.groupId)));
  assert.ok(realRows.filter((r) => r.split === 'train').every((r) => trainRealKeys.has(r.groupId)));
  const splitValSim = new Set(v.split.simulated.valGroupKeys);
  const splitTrainSim = new Set(v.split.simulated.trainGroupKeys);
  for (const key of splitValSim) assert.match(key, /^sim:/);
  for (const key of splitValSim) assert.ok(!splitTrainSim.has(key));
  assert.ok(simRows.filter((r) => r.split === 'validation').every((r) => splitValSim.has(r.groupId)));
  assert.equal(v.split.real.valRows, v.split.real.labelCounts.validation.none + v.split.real.labelCounts.validation.tactical +
    v.split.real.labelCounts.validation.positional + v.split.real.labelCounts.validation.opening);
  assert.equal(v.train.rows, realRows.filter((r) => r.split === 'train').length + simRows.filter((r) => r.split === 'train').length);

  // Metrics in the package are genuinely those of the loaded model on the held-out rows.
  const model = loadDeuteriumModel(JSON.parse(JSON.stringify(pkg)));
  const recomputedReal = computeClassifierMetrics(
    realRows.filter((r) => r.split === 'validation'), (x) => model.predict(x), CATEGORIES);
  assert.equal(recomputedReal.rows, v.real.rows);
  assert.ok(Math.abs(recomputedReal.accuracy - v.real.accuracy) < 1e-9);
  assert.ok(Math.abs(recomputedReal.logLoss - v.real.logLoss) < 1e-9);
  assert.ok(v.real.accuracy >= 0 && v.real.accuracy <= 1);
  assert.ok(v.real.logLoss > 0);
  assert.equal(Object.values(v.real.perClass).reduce((sum, c) => sum + c.support, 0), v.real.rows);
  assert.equal(v.real.confusionMatrix.flat().reduce((a, b) => a + b, 0), v.real.rows);
  assert.equal(pkg.provenance.mix.validationRowsReal, v.real.rows);
  assert.equal(pkg.provenance.mix.validationRowsSimulated, v.simulated.rows);
  assert.equal(pkg.provenance.mix.trainRowsReal + pkg.provenance.mix.trainRowsSimulated, v.train.rows);
  assert.equal(pkg.calibration.method, 'none');
  assert.equal(pkg.compatibility.featureDefsVersion, 'v2');
  assert.deepEqual(validateModelPackage(pkg), { ok: true, errors: [] });
  assert.ok(loadDeuteriumModel(pkg, { requireRealData: true }));

  // The same options are byte-for-byte reproducible (including no wall-clock fields).
  const again = runTrainingPipeline({
    pgnSources: fixtureSources(), simulatedRows: 480, seed: 20261221, rounds: 8, maxDepth: 2,
    version: 'deuterium-model-test-2', sourceDescription: 'Tiny test fixture only',
  });
  assert.equal(JSON.stringify(again.package), JSON.stringify(pkg));
  assert.equal(result.rows.length, again.rows.length);
  assert.deepEqual(again.rows, result.rows);
  // And changing the seed changes the split/simulated sample.
  const differentSeed = runTrainingPipeline({
    pgnSources: fixtureSources(), simulatedRows: 480, seed: 20261222, rounds: 8, maxDepth: 2,
    version: 'deuterium-model-test-2', sourceDescription: 'Tiny test fixture only',
  });
  assert.notEqual(JSON.stringify(differentSeed.package), JSON.stringify(pkg));
});

test('simulated-only provenance is unmistakable; no data throws', () => {
  const result = runTrainingPipeline({ pgnSources: [], simulatedRows: 420, seed: 20261221, rounds: 6, version: 'sim-only-test' });
  const pkg = result.package;
  assert.equal(pkg.provenance.kind, 'simulated-only');
  assert.equal(pkg.provenance.realDataIncluded, false);
  assert.equal(pkg.provenance.realRows, 0);
  assert.equal(pkg.provenance.simulatedRows, 420);
  assert.equal(pkg.provenance.real.present, false);
  assert.equal(pkg.provenance.simulated.present, true);
  assert.equal(pkg.validation.primary, 'simulated');
  assert.equal(pkg.validation.real, null);
  assert.ok(pkg.validation.simulated.rows > 0);
  assert.match(pkg.provenance.mix.headline, /SIMULATED-ONLY/);
  assert.match(pkg.validation.note, /real|simulated/i);
  assert.ok(result.rows.every((r) => r.isSimulated === true && r.provenance === 'simulated-calibration'));
  assert.ok(pkg.provenance.warnings.some((w) => /SIMULATED-ONLY/.test(w)));
  assert.deepEqual(validateModelPackage(pkg), { ok: true, errors: [] });
  const loaded = loadDeuteriumModel(pkg);
  assert.equal(loaded.provenance.realDataIncluded, false);
  assert.throws(() => loadDeuteriumModel(pkg, { requireRealData: true }), /SIMULATED|real data/);
  assert.throws(() => runTrainingPipeline({ pgnSources: [], simulatedRows: 0 }), /no training rows/);
  // Real-only is also allowed and still reports real validation as primary.
  const realOnly = runTrainingPipeline({ pgnSources: fixtureSources(), simulatedRows: 0, seed: 20261221, rounds: 2, version: 'real-only-test' });
  assert.equal(realOnly.package.provenance.kind, 'real-human-pgn');
  assert.equal(realOnly.package.validation.primary, 'real');
  assert.equal(realOnly.package.validation.simulated, null);
  assert.equal(realOnly.package.provenance.simulated.present, false);
});

test('validator and loader reject malformed packages and bad feature vectors', () => {
  const base = mixedFixture().package;
  const clone = () => structuredClone(base);
  const rejects = (mutate, pattern) => {
    const pkg = clone();
    mutate(pkg);
    const result = validateModelPackage(pkg);
    assert.equal(result.ok, false, `expected rejection matching ${pattern}`);
    assert.match(result.errors.join(' | '), pattern);
    assert.throws(() => assertValidModelPackage(pkg), /invalid deuterium model package/);
    assert.throws(() => loadDeuteriumModel(pkg), /invalid deuterium model package/);
  };

  rejects((p) => { p.schema = 'not-deuterium'; }, /schema/);
  rejects((p) => { p.schemaVersion = 1; }, /schemaVersion/);
  rejects((p) => { p.modelType = 'mlp'; }, /modelType/);
  rejects((p) => { p.categories.push('none'); }, /unique|trees length/);
  rejects((p) => { p.baseScores.pop(); }, /baseScores/);
  rejects((p) => { p.baseScores[0] = null; }, /baseScores\[0\] must be finite/);
  rejects((p) => { p.trees.pop(); }, /trees length/);
  rejects((p) => { p.boosting.maxDepth = 0; }, /maxDepth/);
  rejects((p) => { p.boosting.featureCount = NUM_FEATURES + 1; }, /featureCount/);
  rejects((p) => { p.featureDefs[0].name = 'wrongFeatureName'; }, /does not match v2 contract/);
  rejects((p) => { p.featureDefs[1].availability = 'whenever'; }, /availability/);
  rejects((p) => { p.compatibility.minVersion = ''; }, /minVersion/);

  const firstSplit = (p) => {
    for (const tree of p.trees) {
      const index = tree.nodes.findIndex((n) => n.value === undefined);
      if (index >= 0) return { tree, index };
    }
    throw new Error('fixture model has no split node');
  };
  const firstLeaf = (p) => {
    for (const tree of p.trees) {
      const index = tree.nodes.findIndex((n) => n.value !== undefined);
      if (index >= 0) return { tree, index };
    }
    throw new Error('fixture model has no leaf node');
  };
  rejects((p) => { const { tree, index } = firstLeaf(p); tree.nodes[index].value = null; }, /value must be finite/);
  rejects((p) => { const { tree, index } = firstLeaf(p); tree.nodes[index].value = 'NaN'; }, /value must be finite/);
  rejects((p) => { const { tree, index } = firstLeaf(p); tree.nodes[index].feature = 3; }, /mixes leaf and split fields/);
  rejects((p) => { const { tree, index } = firstSplit(p); tree.nodes[index].feature = 999; }, /feature out of range/);
  rejects((p) => { const { tree, index } = firstSplit(p); tree.nodes[index].threshold = null; }, /threshold must be finite/);
  rejects((p) => { const { tree, index } = firstSplit(p); tree.nodes[index].left = tree.nodes.length; }, /child index out of range/);
  rejects((p) => { const { tree, index } = firstSplit(p); tree.nodes[index].left = index; }, /distinct later child nodes/);
  rejects((p) => { const { tree, index } = firstSplit(p); tree.nodes[index].right = tree.nodes[index].left; }, /distinct later child nodes/);
  rejects((p) => { p.trees[1].classId = p.trees[0].classId; p.trees[1].round = p.trees[0].round; }, /duplicates classId\/round/);
  rejects((p) => { p.trees[0].classId = 99; }, /classId out of range/);
  rejects((p) => { p.trees[0].round = 999; }, /round out of range/);
  rejects((p) => { p.trees[0].nodes.push({ value: 0.5 }); }, /unreachable node/);
  rejects((p) => { p.trees[0].nodes.push({ feature: 0, threshold: 0, left: p.trees[0].nodes.length, right: p.trees[0].nodes.length }); }, /distinct later child nodes|unreachable|out of range/);

  rejects((p) => { p.validation.real = null; }, /validation\.primary is "real"/);
  rejects((p) => { p.validation.primary = 'simulated'; }, /primary must be "real"/);
  rejects((p) => { p.validation.real.accuracy = 2; }, /accuracy/);
  rejects((p) => { delete p.validation.split; }, /validation\.split/);
  rejects((p) => { p.provenance.realDataIncluded = false; }, /contradicts/);
  rejects((p) => { p.provenance.realRows = 0; }, /contradicts/);
  rejects((p) => { p.provenance.simulatedRows = 0; }, /simulated\.present contradicts|contradicts/);
  rejects((p) => { p.provenance.kind = 'real-human-pgn'; p.provenance.simulatedRows = 0; p.provenance.simulated.present = false; p.validation.simulated = null; p.validation.split.simulated = null; }, /contradicts|simulated/);
  rejects((p) => { delete p.boosting; }, /boosting/);

  // Structurally valid but incompatible feature schema: validator lets it through, loader rejects.
  const incompatible = clone();
  incompatible.compatibility.featureDefsVersion = 'v3';
  assert.equal(validateModelPackage(incompatible).ok, true);
  assert.throws(() => loadDeuteriumModel(incompatible), /unsupported featureDefsVersion/);
  assert.throws(() => loadDeuteriumModel({}), /invalid deuterium model package/);
  assert.throws(() => loadDeuteriumModel(null), /invalid deuterium model package/);

  // Loader facade behaviour.
  const model = loadDeuteriumModel(JSON.parse(JSON.stringify(base)));
  const features = mixedFixture().rows[0].features;
  const p = model.predict(features);
  assert.equal(p.length, CATEGORIES.length);
  assert.ok(Math.abs(p.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  assert.ok(p.every((v) => v >= 0 && v <= 1));
  const labeled = model.predictLabel(features);
  assert.equal(labeled.probabilities.length, 4);
  assert.equal(labeled.label, CATEGORIES[argmax(p)]);
  assert.equal(model.features.length, NUM_FEATURES);
  assert.deepEqual(model.categories, CATEGORIES);
  assert.equal(model.name, 'deuterium-model-test-2');
  assert.throws(() => model.predict(features.slice(0, -1)), /feature length mismatch/);
  const withNaN = features.slice(); withNaN[3] = NaN;
  assert.throws(() => model.predict(withNaN), /finite number/);
  const withString = features.slice(); withString[0] = '1';
  assert.throws(() => model.predict(withString), /finite number/);
  assert.throws(() => model.predict('not-an-array'), /feature length mismatch/);
  // Batch wrapper accepts vectors or {features} objects.
  assert.deepEqual(model.predictBatch([features, { features }]), [p, p]);

  const dir = mkdtempSync(join(tmpdir(), 'deuterium-loader-'));
  try {
    const goodPath = join(dir, 'good.json');
    writeFileSync(goodPath, JSON.stringify(base));
    assert.deepEqual(loadDeuteriumModel(goodPath).predict(features), p);
    const badJson = join(dir, 'bad.json');
    writeFileSync(badJson, '{ not json');
    assert.throws(() => loadDeuteriumModel(badJson), /invalid JSON/);
    assert.throws(() => loadDeuteriumModel(join(dir, 'missing.json')), /cannot read/);
    const badPkg = join(dir, 'bad-pkg.json');
    writeFileSync(badPkg, JSON.stringify({ ...base, schemaVersion: 99 }));
    assert.throws(() => loadDeuteriumModel(badPkg), /schemaVersion/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Glicko skill estimator: uncertainty, direction, and conservative difficulty target', () => {
  const fresh = new GlickoSkillEstimator();
  assert.equal(fresh.games, 0);
  assert.equal(fresh.expectedScore(1500, 80), 0.5);
  const expected = fresh.expectedScore(1500, 80);
  const win = fresh.update({ opponentRating: 1500, opponentRd: 80, score: 1 });
  assert.equal(fresh.games, 1);
  assert.ok(fresh.rating > 1500, `win should raise rating (${fresh.rating})`);
  assert.ok(fresh.rd < 350, `a game should reduce RD (${fresh.rd})`);
  assert.ok(Math.abs(win.delta - (fresh.rating - 1500)) < 1e-4); // delta is rounded to 4dp in the result
  assert.ok(Math.abs(win.expected - expected) < 1e-6);

  const loser = new GlickoSkillEstimator();
  loser.update({ opponentRating: 1500, opponentRd: 80, score: 0 });
  assert.ok(loser.rating < 1500);
  const drawer = new GlickoSkillEstimator();
  drawer.update({ opponentRating: 1500, opponentRd: 80, score: 0.5 });
  assert.ok(Math.abs(drawer.rating - 1500) < 1e-9);

  // Determinism and convergence: repeated wins strengthen both belief and confidence.
  const a = new GlickoSkillEstimator();
  const b = new GlickoSkillEstimator();
  for (let i = 0; i < 12; i++) {
    a.update({ opponentRating: 1550, opponentRd: 60, score: 1 });
    b.update({ opponentRating: 1550, opponentRd: 60, score: 1 });
  }
  assert.equal(a.rating, b.rating);
  assert.equal(a.rd, b.rd);
  assert.ok(a.rating > 1700);
  assert.ok(a.rd < 150 && a.rd < 350, 'repeated wins must keep shrinking uncertainty');
  const conservative = a.conservativeRating(1);
  assert.ok(Math.abs(conservative - (a.rating - a.rd)) < 1e-12);
  const ci = a.confidenceInterval(1.96);
  assert.ok(ci.low < a.rating && ci.high > a.rating);
  assert.ok(Math.abs((ci.high - a.rating) - (a.rating - ci.low)) < 1e-9);
  assert.throws(() => a.update({ opponentRating: 1500, opponentRd: 80, score: 1.5 }), /score/);
  assert.throws(() => a.update({ opponentRating: NaN, opponentRd: 80, score: 1 }), /finite/);
  assert.throws(() => a.difficultyTarget({ targetSuccess: 1 }), /targetSuccess/);
  assert.ok(new GlickoSkillEstimator({ rating: 1800 }).expectedScore(1500, 80) > 0.5);
  assert.ok(new GlickoSkillEstimator({ rating: 1200 }).expectedScore(1500, 80) < 0.5);

  // Uncertainty lowers the conservative difficulty target; higher target success raises it.
  const uncertain = new GlickoSkillEstimator({ rating: 1500, rd: 350 });
  const certain = new GlickoSkillEstimator({ rating: 1500, rd: 50 });
  const tUncertain = uncertain.difficultyTarget({ targetSuccess: 0.7, confidenceZ: 1 });
  const tCertain = certain.difficultyTarget({ targetSuccess: 0.7, confidenceZ: 1 });
  assert.ok(tUncertain.targetOpponentRating < tCertain.targetOpponentRating);
  assert.ok(Math.abs(tCertain.targetOpponentRating - (1500 - 50 + 400 * Math.log10(0.7 / 0.3))) < 0.02);
  const tHarder = certain.difficultyTarget({ targetSuccess: 0.8, confidenceZ: 1 });
  assert.ok(tHarder.targetOpponentRating > tCertain.targetOpponentRating);
  const tBounded = new GlickoSkillEstimator({ rating: 4000, rd: 10 }).difficultyTarget({ targetSuccess: 0.7, maxRating: 3000 });
  assert.equal(tBounded.targetOpponentRating, 3000);
  assert.ok(tCertain.difficulty01 >= 0 && tCertain.difficulty01 <= 1);
  // Stronger estimated skill targets harder opponents.
  const strong = new GlickoSkillEstimator({ rating: 1900, rd: 60 });
  assert.ok(strong.difficultyTarget().targetOpponentRating > certain.difficultyTarget().targetOpponentRating);
});

test('player profiles are separate from the global model; simulated calibration stays flagged', () => {
  const profile = createPlayerProfile('elena');
  assert.equal(profile.schema, PROFILE_SCHEMA);
  assert.equal(profile.schemaVersion, PROFILE_SCHEMA_VERSION);
  assert.notEqual(profile.schema, MODEL_SCHEMA);
  assert.equal(validatePlayerProfile(profile).ok, true);
  assert.equal(validateModelPackage(profile).ok, false);
  assert.throws(() => loadDeuteriumModel(profile), /invalid deuterium model package/);
  assert.equal('trees' in profile, false);
  assert.equal('baseScores' in profile, false);

  const updated = updateProfileWithGame(profile, { opponentRating: 1500, opponentRd: 80, score: 1, gameId: 'g1', at: '2026-12-21T00:00:00.000Z' });
  assert.notEqual(updated, profile);
  assert.equal(profile.skill.games, 0); // pure update: original untouched
  assert.equal(profile.skill.rating, 1500);
  assert.equal(updated.skill.games, 1);
  assert.ok(updated.skill.rating > 1500);
  assert.ok(updated.skill.ratingDeviation < 350);
  assert.equal(updated.skill.history.length, 1);
  assert.equal(updated.provenance.realGames, 1);
  assert.equal(updated.provenance.simulatedGames, 0);
  assert.equal(updated.skill.history[0].gameId, 'g1');
  assert.equal(updated.skill.lastUpdatedAt, '2026-12-21T00:00:00.000Z');
  const simUpdate = updateProfileWithGame(updated, { opponentRating: 1500, opponentRd: 80, score: 0, simulated: true });
  assert.equal(simUpdate.provenance.realGames, 1);
  assert.equal(simUpdate.provenance.simulatedGames, 1);
  assert.equal(simUpdate.skill.history[1].simulated, true);
  assert.equal(validatePlayerProfile(simUpdate).ok, true);
  assert.equal(GlickoSkillEstimator.fromProfile(simUpdate).rating, simUpdate.skill.rating);
  assert.ok(updated.difficulty && updated.provenance.note.includes('SIMULATED'));

  // Invalid profiles are rejected.
  for (const mutate of [
    (p) => { p.schema = 'deuterium-model-package'; },
    (p) => { p.skill.ratingDeviation = -1; },
    (p) => { p.skill.history.push({ ...p.skill.history[0] }); }, // history length != games
    (p) => { p.provenance.simulatedGames = -1; },
    (p) => { p.difficulty.targetSuccess = 1; },
  ]) {
    const bad = structuredClone(updated);
    mutate(bad);
    assert.equal(validatePlayerProfile(bad).ok, false);
    assert.throws(() => assertValidPlayerProfile(bad), /invalid deuterium player profile/);
    assert.throws(() => updateProfileWithGame(bad, { opponentRating: 1500, opponentRd: 80, score: 1 }));
  }

  // Simulated calibration games -> profiles. They are flagged simulated and must not be
  // treated as evidence of human skill; estimated ordering should still reflect the
  // synthetic true strengths (newcomer < club < strong).
  const games = generateSimulatedCalibrationGames({ seed: 20261221 });
  const { profiles, summaries } = buildProfilesFromCalibrationGames(games);
  assert.equal(profiles.length, 3);
  assert.deepEqual(summaries.map((s) => s.playerId), ['sim-newcomer', 'sim-club-player', 'sim-strong-player']);
  const byId = Object.fromEntries(summaries.map((s) => [s.playerId, s]));
  assert.ok(byId['sim-newcomer'].rating < byId['sim-club-player'].rating);
  assert.ok(byId['sim-club-player'].rating < byId['sim-strong-player'].rating);
  for (const s of summaries) {
    assert.equal(s.simulatedGames, s.games);
    assert.equal(s.realGames, 0);
    assert.ok(Number.isFinite(s.difficultyTarget.targetOpponentRating));
  }
  for (const p of profiles) {
    assert.equal(validatePlayerProfile(p).ok, true);
    assert.equal(p.provenance.simulatedGames, p.skill.games);
    assert.equal(p.provenance.realGames, 0);
    assert.equal(validateModelPackage(p).ok, false);
  }
});

test('fetchLichessPgn uses the documented public API URL and validates its inputs (mock fetch)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'deuterium-fetch-'));
  try {
    let seenUrl = null, seenInit = null;
    const mockFetch = async (url, init) => {
      seenUrl = String(url); seenInit = init;
      return { ok: true, status: 200, text: async () => FIXTURE_PGN };
    };
    const out = join(dir, 'nested', 'sample.pgn');
    const result = await fetchLichessPgn({ username: 'german11', maxGames: 24, perf: 'blitz', outPath: out, fetchImpl: mockFetch });
    const url = new URL(seenUrl);
    assert.equal(url.origin + url.pathname, 'https://lichess.org/api/games/user/german11');
    assert.equal(url.searchParams.get('max'), '24');
    assert.equal(url.searchParams.get('rated'), 'true');
    assert.equal(url.searchParams.get('perfType'), 'blitz');
    assert.equal(url.searchParams.get('clocks'), 'true');
    assert.equal(url.searchParams.get('opening'), 'true');
    assert.equal(seenInit.headers.Accept, 'application/x-chess-pgn');
    assert.match(seenInit.headers['User-Agent'], /Deuterium/);
    assert.equal(result.ok, true);
    assert.equal(result.games, 4);
    assert.equal(readFileSync(out, 'utf8'), FIXTURE_PGN);
    await assert.rejects(fetchLichessPgn({ username: 'german11', maxGames: 101, outPath: out, fetchImpl: mockFetch }), /max-games/);
    await assert.rejects(fetchLichessPgn({ username: 'bad name!', outPath: out, fetchImpl: mockFetch }), /username/);
    await assert.rejects(fetchLichessPgn({ username: 'german11', outPath: out, fetchImpl: async () => ({ ok: false, status: 429, text: async () => '' }) }), /HTTP 429/);
    await assert.rejects(fetchLichessPgn({ username: 'german11', outPath: out, fetchImpl: async () => ({ ok: true, status: 200, text: async () => '' }) }), /no PGN games/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI end-to-end: repeated runs are byte-identical; report, validate, predict, skill commands', () => {
  const dir = mkdtempSync(join(tmpdir(), 'deuterium-cli-'));
  try {
    const dataDir = join(dir, 'data');
    mkdirSync(dataDir);
    writeFileSync(join(dataDir, 'sample.pgn'), FIXTURE_PGN);
    writeFileSync(join(dataDir, 'not-a-pgn.txt'), 'ignored');
    const out1 = join(dir, 'state', 'model.json');
    const out2 = join(dir, 'state', 'model2.json');
    const common = ['--data-dir', dataDir, '--simulated-rows', '360', '--rounds', '6', '--depth', '2', '--seed', '20261221', '--quiet'];
    const run = (args) => spawnSync(process.execPath, [CLI, ...args], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
    const r1 = run([...common, '--out', out1]);
    assert.equal(r1.status, 0, r1.stderr);
    const r2 = run([...common, '--out', out2]);
    assert.equal(r2.status, 0, r2.stderr);
    assert.equal(r1.stderr, '');
    assert.ok(existsSync(out1) && existsSync(out1.replace(/\.json$/, '') + '.report.json'));
    assert.ok(existsSync(out2) && existsSync(out2.replace(/\.json$/, '') + '.report.json'));
    // stdout holds only the JSON summary in quiet mode.
    const summary = JSON.parse(r1.stdout);
    assert.equal(summary.ok, true);
    assert.equal(summary.provenance.kind, 'mixed-real-human-and-simulated');
    assert.equal(summary.primary, 'real');
    assert.ok(summary.validation.rows > 0);
    assert.equal(summary.rows.real, 56);
    assert.equal(summary.rows.simulated, 360);
    assert.equal(summary.report, out1.replace(/\.json$/, '') + '.report.json');
    assert.equal(summary.elapsedMs >= 0, true);
    // Repeated run is deterministic and overwrites outputs without appending.
    const bytes1 = readFileSync(out1);
    const bytes2 = readFileSync(out2);
    assert.ok(bytes1.equals(bytes2), 'identical CLI runs must produce byte-identical model packages');
    assert.equal(JSON.parse(readFileSync(out1, 'utf8')).createdAt, null);
    const report = JSON.parse(readFileSync(summary.report, 'utf8'));
    assert.equal(report.ok, true);
    assert.equal(report.sha256, summary.sha256);
    assert.equal(report.sha256, sha256Hex(bytes1.toString('utf8')));
    assert.equal(report.provenance.realDataIncluded, true);
    assert.equal(report.validation.real.rows, summary.validation.rows);
    assert.ok(report.elapsedMs >= 0);

    // validate command accepts the written package.
    const rv = run(['--validate', out1]);
    assert.equal(rv.status, 0, rv.stderr);
    const validated = JSON.parse(rv.stdout);
    assert.equal(validated.ok, true);
    assert.equal(validated.valid, true);
    assert.equal(validated.loadable, true);
    assert.deepEqual(validated.errors, []);
    assert.equal(validated.treeCount, 6 * 4);
    // malformed package -> validate exits 1 and says why.
    const pkg = JSON.parse(readFileSync(out1, 'utf8'));
    const badPath = join(dir, 'bad.json');
    writeFileSync(badPath, JSON.stringify({ ...pkg, baseScores: [] }));
    const rb = run(['--validate', badPath]);
    assert.equal(rb.status, 1);
    const badOut = JSON.parse(rb.stdout);
    assert.equal(badOut.ok, false);
    assert.equal(badOut.valid, false);
    assert.match(badOut.errors.join(' '), /baseScores/);

    // predict command returns a probability distribution in class order.
    const featuresArg = JSON.stringify(mixedFixture().rows[0].features);
    const rp = run(['--predict', out1, '--features', featuresArg]);
    assert.equal(rp.status, 0, rp.stderr);
    const prediction = JSON.parse(rp.stdout);
    assert.equal(prediction.ok, true);
    assert.deepEqual(prediction.categories, CATEGORIES);
    assert.equal(prediction.probabilities.length, 4);
    assert.ok(Math.abs(prediction.probabilities.reduce((a, b) => a + b, 0) - 1) < 1e-9);
    assert.ok(CATEGORIES.includes(prediction.predicted));
    assert.equal(prediction.realDataIncluded, true);
    const rpBad = run(['--predict', out1, '--features', '[1,2,3]']);
    assert.equal(rpBad.status, 1);
    assert.match(rpBad.stderr, /feature length mismatch/);

    // skill command: calibration games JSON -> separate profile files.
    const gamesPath = join(dir, 'games.json');
    writeFileSync(gamesPath, JSON.stringify(generateSimulatedCalibrationGames({ seed: 7 })));
    const profilesDir = join(dir, 'profiles');
    const rs = run(['--skill-games', gamesPath, '--profiles-dir', profilesDir]);
    assert.equal(rs.status, 0, rs.stderr);
    const skillOut = JSON.parse(rs.stdout);
    assert.equal(skillOut.ok, true);
    assert.equal(skillOut.profiles.length, 3);
    assert.equal(skillOut.wrote.length, 3);
    for (const file of skillOut.wrote) {
      const profile = JSON.parse(readFileSync(file, 'utf8'));
      assert.equal(validatePlayerProfile(profile).ok, true);
      assert.equal(profile.schema, PROFILE_SCHEMA);
      assert.equal(profile.provenance.simulatedGames, profile.skill.games);
      assert.equal(validateModelPackage(profile).ok, false);
    }
    // parseArgv supports --key=value and booleans.
    const parsed = parseArgv(['--out=a.json', '--no-simulated', '--rounds', '4', 'pos']);
    assert.equal(parsed.out, 'a.json');
    assert.equal(parsed['no-simulated'], true);
    assert.equal(parsed.rounds, '4');
    assert.deepEqual(parsed._, ['pos']);
    assert.throws(() => parseArgv(['--out']), /missing value/);
    assert.equal(TRAIN_DEFAULTS.rounds, 24);
    assert.equal(TRAIN_DEFAULTS.maxDepth, 2);
    assert.equal(TRAIN_DEFAULTS.simulatedRows, 1800);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
