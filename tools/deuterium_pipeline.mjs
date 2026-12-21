#!/usr/bin/env node
// Deuterium v2 training pipeline CLI (owner spec docs/FUSION_FINAL_DECISIONS_2026-12-21.md §1).
//
// One command trains from local PGNs + clearly-labelled SIMULATED calibration rows, writes a
// versioned model package + small report, and can validate/load/predict/fetch a sample.
//
//   node tools/deuterium_pipeline.mjs --out models/deuterium-model-v2.json \
//        --data-dir data --rounds 24 --depth 2 --lr 0.15
//
// Honesty rules enforced here:
//  * simulated rows are always flagged isSimulated:true / provenance 'simulated-calibration';
//  * real rows use HEURISTIC labels (material/activity/opening rules), never a claimed teacher;
//  * headline validation is the grouped-by-game holdout of REAL human rows whenever any exist;
//  * no real PGN rows => package/report say simulated-only;
//  * timestamps are excluded from the model package by default so repeated runs are byte-identical.
import {
  readFileSync, writeFileSync, mkdirSync, renameSync, unlinkSync, existsSync, statSync,
} from 'node:fs';
import { dirname, resolve, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

import {
  MODEL_SCHEMA, MODEL_SCHEMA_VERSION, MODEL_TYPE, MODEL_VERSION, FEATURE_SCHEMA_VERSION,
  CATEGORIES, FEATURE_DEFS, FEATURE_NAMES, NUM_FEATURES, LABEL_VERSION, LABEL_DEFINITIONS, LABEL_NOTES,
} from './deuterium_schema.mjs';
import { clamp, round, sha256Hex, softmax } from './deuterium_util.mjs';
import {
  buildRealRowsFromPgns, splitRowsByGroup, countLabels, listPgnFiles, readPgnSources, parsePgnGames,
} from './deuterium_dataset.mjs';
import { generateSimulatedRows, generateSimulatedCalibrationGames, SIMULATED_POLICY_VERSION } from './deuterium_simulated.mjs';
import { trainGbdt, predictGbdtProbabilities, computeClassifierMetrics } from './deuterium_gbdt.mjs';
import { validateModelPackage, assertValidModelPackage, loadDeuteriumModel } from './deuterium_model.mjs';
import { buildProfilesFromCalibrationGames, GlickoSkillEstimator } from './deuterium_skill.mjs';

export {
  loadDeuteriumModel, validateModelPackage, trainGbdt, predictGbdtProbabilities, computeClassifierMetrics,
  generateSimulatedRows, generateSimulatedCalibrationGames, buildRealRowsFromPgns, splitRowsByGroup,
  GlickoSkillEstimator, buildProfilesFromCalibrationGames, parsePgnGames, FEATURE_DEFS, FEATURE_NAMES, CATEGORIES,
};

export const PACKAGE_SCHEMA_VERSION = 2;
export const PIPELINE_VERSION = 'deuterium-pipeline-2.0.0';
export const TRAIN_DEFAULTS = Object.freeze({
  seed: 20261221,
  rounds: 24,
  maxDepth: 2,
  learningRate: 0.15,
  minSamplesLeaf: 15,
  l2: 1.0,
  minGain: 1e-7,
  subsample: 1.0,
  featureSubsample: 1.0,
  labelSmoothing: 0,
  hardExampleGamma: 0,
  simulatedRows: 1800,
  simWeight: 0.5,
  classWeight: 'none',
  valFraction: 0.2,
  version: MODEL_VERSION,
  createdAt: null,
  sourceDescription: null,
});

const BUNDLED_SAMPLE = fileURLToPath(new URL('./deuterium_sample_lichess.pgn', import.meta.url));
const SAMPLE_API_NOTE = 'Small public sample from the Lichess API: https://lichess.org/api/games/user/<username>?max=N&rated=true&perfType=blitz&clocks=true&opening=true (one account, tiny, not representative; fetched only for offline Deuterium development).';

export function writeFileAtomic(path, data) {
  const absolute = resolve(path);
  mkdirSync(dirname(absolute), { recursive: true });
  const tmp = `${absolute}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, data);
    renameSync(tmp, absolute);
  } catch (error) {
    try { if (existsSync(tmp)) unlinkSync(tmp); } catch { /* ignore cleanup failure */ }
    throw error;
  }
}

// Fetch a SMALL public human PGN sample from the documented Lichess API. Capped at 100
// games on purpose: this is a sample generator, not a bulk downloader. No API token needed.
export async function fetchLichessPgn({
  username, maxGames = 20, perf = 'blitz', rated = true, outPath,
  clocks = true, opening = true, timeoutMs = 30000, fetchImpl = fetch,
} = {}) {
  if (typeof username !== 'string' || !/^[A-Za-z0-9_-]{2,50}$/.test(username)) {
    throw new Error('fetch-lichess: username must match /^[A-Za-z0-9_-]{2,50}$/');
  }
  const max = Number(maxGames);
  if (!Number.isInteger(max) || max < 1 || max > 100) throw new Error('fetch-lichess: --max-games must be an integer in [1,100] (small sample only)');
  if (!/^[a-z]+$/.test(perf)) throw new Error('fetch-lichess: --perf must be a lowercase Lichess perfType (e.g. blitz)');
  if (!outPath) throw new Error('fetch-lichess: --pgn-out <path> is required');
  const url = new URL(`https://lichess.org/api/games/user/${encodeURIComponent(username)}`);
  url.searchParams.set('max', String(max));
  if (rated) url.searchParams.set('rated', 'true');
  url.searchParams.set('perfType', perf);
  if (clocks) url.searchParams.set('clocks', 'true');
  if (opening) url.searchParams.set('opening', 'true');
  const response = await fetchImpl(url, {
    headers: {
      Accept: 'application/x-chess-pgn',
      'User-Agent': 'Tritium-Deuterium-pipeline/2.0 (small offline sample; Node built-in fetch)',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`Lichess API returned HTTP ${response.status}`);
  const text = await response.text();
  const games = parsePgnGames(text);
  if (games.length === 0) throw new Error('Lichess API returned no PGN games (account/perf/filter may have no games)');
  writeFileAtomic(outPath, text);
  return {
    ok: true, out: outPath, url: url.href, requestedMax: max, games: games.length,
    bytes: Buffer.byteLength(text), fetchedAt: new Date().toISOString(),
    note: 'Fetched a SMALL public Lichess sample. Real human games; NOT simulated. Keep attribution and respect Lichess API terms; do not redistribute at scale.',
  };
}

// Core training (no network, no writing): returns { package, report, rows, warnings }.
export function runTrainingPipeline(options = {}) {
  const started = performance.now();
  const opts = { ...TRAIN_DEFAULTS, ...options };
  const seed = Number(opts.seed);
  if (!Number.isInteger(seed)) throw new Error('seed must be an integer');
  const valFraction = Number(opts.valFraction);
  if (!(valFraction > 0 && valFraction < 1)) throw new Error('valFraction must be in (0,1)');
  const simulatedRowsRequested = Math.max(0, Math.floor(Number(opts.simulatedRows) || 0));
  if (simulatedRowsRequested > 0 && !(Number(opts.simWeight) > 0)) throw new Error('simWeight must be > 0 when simulated rows are requested');
  const pgnSources = opts.pgnSources || [];

  const realImport = buildRealRowsFromPgns(pgnSources);
  const simSeed = (seed ^ 0x9e3779b9) >>> 0;
  const simImport = generateSimulatedRows({ count: simulatedRowsRequested, seed });
  const realPresent = realImport.rows.length > 0;
  const simPresent = simImport.rows.length > 0;
  if (!realPresent && !simPresent) {
    throw new Error('no training rows: no usable real PGN games were imported and simulatedRows is 0');
  }

  const warnings = [];
  for (const w of realImport.warnings) warnings.push(`real PGN: ${w}`);
  if (!realPresent) warnings.push('SIMULATED-ONLY: no usable real human PGN rows were supplied, so headline metrics describe synthetic calibration data only.');

  let realSplit = null, simSplit = null;
  if (realPresent) {
    realSplit = splitRowsByGroup(realImport.rows, { valFraction, seed });
    for (const row of realSplit.rows) row.weight = 1;
  }
  if (simPresent) {
    simSplit = splitRowsByGroup(simImport.rows, { valFraction, seed: simSeed });
    for (const row of simSplit.rows) row.weight = Number(opts.simWeight);
  }
  const allRows = [...(realSplit?.rows || []), ...(simSplit?.rows || [])];
  const trainRows = allRows.filter((r) => r.split === 'train');
  const valRealRows = (realSplit?.rows || []).filter((r) => r.split === 'validation');
  const valSimRows = (simSplit?.rows || []).filter((r) => r.split === 'validation');
  const trainRealRows = (realSplit?.rows || []).filter((r) => r.split === 'train');
  const trainSimRows = (simSplit?.rows || []).filter((r) => r.split === 'train');
  if (trainRows.length === 0) throw new Error('no training rows in the train split');

  const classWeightMode = String(opts.classWeight || 'none');
  if (!['none', 'balanced', 'sqrt'].includes(classWeightMode)) throw new Error("classWeight must be 'none', 'balanced' or 'sqrt'");
  let classWeightMultipliers = null;
  if (classWeightMode !== 'none') {
    const classCounts = new Array(CATEGORIES.length).fill(0);
    for (const row of trainRows) classCounts[row.label]++;
    classWeightMultipliers = classCounts.map((count) => count > 0 ? trainRows.length / (CATEGORIES.length * count) : 0);
    if (classWeightMode === 'sqrt') classWeightMultipliers = classWeightMultipliers.map((v) => Math.sqrt(v));
    for (const row of trainRows) row.weight *= classWeightMultipliers[row.label];
  }

  const trained = trainGbdt({
    rows: trainRows.map((r) => ({ features: r.features, label: r.label, weight: r.weight })),
    numClasses: CATEGORIES.length,
    rounds: Number(opts.rounds), maxDepth: Number(opts.maxDepth), learningRate: Number(opts.learningRate),
    minSamplesLeaf: Number(opts.minSamplesLeaf), l2: Number(opts.l2), minGain: Number(opts.minGain),
    subsample: Number(opts.subsample), featureSubsample: Number(opts.featureSubsample), seed,
    labelSmoothing: Number(opts.labelSmoothing), hardExampleGamma: Number(opts.hardExampleGamma),
  });
  const coreModel = { numClasses: CATEGORIES.length, baseScores: trained.baseScores, trees: trained.trees };
  const predictor = (x) => predictGbdtProbabilities(coreModel, x);
  const metricsReal = computeClassifierMetrics(valRealRows, predictor, CATEGORIES);
  const metricsSim = computeClassifierMetrics(valSimRows, predictor, CATEGORIES);
  const metricsTrain = computeClassifierMetrics(trainRows, predictor, CATEGORIES);
  const primary = metricsReal ? 'real' : 'simulated';

  const mix = {
    realRows: realImport.rows.length, simulatedRows: simImport.rows.length,
    trainRowsReal: trainRealRows.length, trainRowsSimulated: trainSimRows.length,
    validationRowsReal: valRealRows.length, validationRowsSimulated: valSimRows.length,
    realTrainingWeight: 1, simulatedTrainingWeight: simPresent ? Number(opts.simWeight) : 0,
    weightingNote: 'Per-row loss weights: real-game rows 1, simulated rows simulatedTrainingWeight. Validation metrics are unweighted and reported separately per provenance.',
    headline: primary === 'real'
      ? 'Headline validation metrics are the held-out REAL human-game rows (split by whole game). Simulated metrics are reported separately and are not evidence of human-game accuracy.'
      : 'SIMULATED-ONLY: no real human PGN data was included; headline metrics describe synthetic calibration data only and must not be presented as real-world accuracy.',
  };

  const provenance = {
    kind: realPresent ? (simPresent ? 'mixed-real-human-and-simulated' : 'real-human-pgn') : 'simulated-only',
    realDataIncluded: realPresent,
    realRows: realImport.rows.length,
    simulatedRows: simImport.rows.length,
    real: {
      present: realPresent,
      description: opts.sourceDescription ||
        (realPresent ? 'Real standard-chess PGN games imported from local files supplied to the pipeline; labels are heuristic.' : 'No real PGN rows were available for this run.'),
      files: realImport.files,
      summary: realImport.summary,
      rows: realImport.rows.length,
      labelCounts: realImport.summary.labelCounts,
      sampleApiNote: SAMPLE_API_NOTE,
      warnings: realImport.warnings,
    },
    simulated: {
      present: simPresent,
      rows: simImport.rows.length,
      generator: 'tools/deuterium_simulated.mjs',
      policyVersion: SIMULATED_POLICY_VERSION,
      seed,
      labelCounts: simImport.summary.labelCounts,
      games: simImport.summary.games,
      note: 'SIMULATED calibration rows generated from a synthetic logistic policy. NOT genuine human games, NOT chess analysis. Included only for initial plumbing/calibration; do not interpret simulated metrics as human-game performance.',
    },
    mix,
    labels: {
      kind: 'heuristic',
      version: LABEL_VERSION,
      teacherEngineUsed: false,
      categories: LABEL_DEFINITIONS,
      notes: LABEL_NOTES,
    },
    warnings: [
      'Labels are deterministic heuristics (material/activity/opening rules), not human annotations or engine evaluations.',
      ...(realPresent ? [] : ['SIMULATED-ONLY package: no real human games were included.']),
      ...(realImport.summary.illegalMoves > 0 ? [`${realImport.summary.illegalMoves} unparseable/illegal move token(s) across ${realImport.summary.illegalMoveGames} PGN game(s); those games were truncated at the failing ply.`] : []),
    ],
  };

  const training = {
    ...trained.boosting,
    trainRows: trainRows.length,
    trainRowsReal: trainRealRows.length,
    trainRowsSimulated: trainSimRows.length,
    trainLabelCounts: countLabels(trainRows),
    trainLabelCountsReal: countLabels(trainRealRows),
    trainLabelCountsSimulated: countLabels(trainSimRows),
    simulatedRowWeight: simPresent ? Number(opts.simWeight) : 0,
    note: 'GBDT trained on the train split only. Seed is used for the grouped split, simulated generator and (only if subsample/featureSubsample < 1) tree sampling.',
    methods: {
      labelSmoothing: { enabled: Number(opts.labelSmoothing) > 0, epsilon: Number(opts.labelSmoothing) },
      hardExampleMining: { enabled: Number(opts.hardExampleGamma) > 0, gamma: Number(opts.hardExampleGamma),
        priority: 'per-round (1 - p_true)^gamma, mean-normalised above base weight' },
      preSortedFeatures: true,
    },
  };
  if (classWeightMode !== 'none') {
    training.classWeightMode = classWeightMode;
    training.classWeightMultipliers = classWeightMultipliers;
    training.classWeightNote = `Class weights (${classWeightMode}) were applied to train-split rows (after row weights: real 1, simulated simWeight); validation metrics are unweighted.`;
  }

  const realSplitSummary = realSplit ? { ...realSplit.summary, seed } : null;
  const simulatedSplitSummary = simSplit ? { ...simSplit.summary, seed: simSeed } : null;

  const validation = {
    split: {
      method: 'grouped-by-game+provenance',
      seed, valFraction,
      real: realSplitSummary,
      simulated: simulatedSplitSummary,
    },
    primary,
    real: metricsReal,
    simulated: metricsSim,
    train: metricsTrain,
    note: 'Whole games are kept together for each provenance. `real` and `simulated` are unweighted holdout metrics. If provenance.realDataIncluded is true, `primary` is real and only `validation.real` is the headline; simulated rows never inflate it.',
  };

  const calibration = {
    method: 'none', temperature: 1,
    note: 'Raw softmax of boosted logits; no post-hoc temperature/Platt scaling was fitted. Held-out expected calibration error (ECE, 10 bins) is reported in validation.real / validation.simulated.',
    baseClassPriors: softmax(trained.baseScores).map((v) => round(v, 6)),
    eceReal: metricsReal ? metricsReal.ece : null,
    eceSimulated: metricsSim ? metricsSim.ece : null,
  };

  const pkg = {
    schema: MODEL_SCHEMA,
    schemaVersion: MODEL_SCHEMA_VERSION,
    version: opts.version || MODEL_VERSION,
    createdAt: opts.createdAt ?? null,
    task: 'mistake-category probability (heuristic labels; softmax GBDT)',
    modelType: MODEL_TYPE,
    categories: CATEGORIES.slice(),
    featureDefs: FEATURE_DEFS,
    featureCount: NUM_FEATURES,
    baseScores: trained.baseScores,
    boosting: trained.boosting,
    trees: trained.trees,
    calibration,
    compatibility: {
      engine: 'Tritium Fusion',
      minVersion: '0.1.57',
      featureDefsVersion: FEATURE_SCHEMA_VERSION,
      modelFormat: 'softmax-gbdt-v2',
      runtime: 'node>=20 ESM, built-in modules only (tested Node 24)',
      integrationStatus: 'pipeline ready for Fusion worker integration; worker wiring is a separate task',
    },
    validation,
    provenance,
    training,
  };
  assertValidModelPackage(pkg);

  const elapsedMs = Math.round(performance.now() - started);
  const report = {
    ok: true, kind: 'deuterium-training-report', reportSchemaVersion: 1,
    pipelineVersion: PIPELINE_VERSION, modelVersion: pkg.version,
    rows: {
      total: allRows.length, real: realImport.rows.length, simulated: simImport.rows.length,
      train: trainRows.length, validation: valRealRows.length + valSimRows.length,
      trainReal: trainRealRows.length, trainSimulated: trainSimRows.length,
      valReal: valRealRows.length, valSimulated: valSimRows.length,
    },
    provenance: {
      kind: provenance.kind, realDataIncluded: realPresent,
      realFiles: realImport.files, siteHosts: realImport.summary.siteHosts,
      simulatedPolicy: SIMULATED_POLICY_VERSION, simulatedSeed: seed,
      mix: { ...mix },
    },
    primary,
    validation: {
      real: metricsReal ? summarizeMetrics(metricsReal) : null,
      simulated: metricsSim ? summarizeMetrics(metricsSim) : null,
    },
    boosting: {
      rounds: trained.boosting.rounds, maxDepth: trained.boosting.maxDepth, learningRate: trained.boosting.learningRate,
      minSamplesLeaf: trained.boosting.minSamplesLeaf, l2: trained.boosting.l2, trees: trained.trees.length,
    },
    trainLabelCounts: training.trainLabelCounts,
    warnings,
    elapsedMs,
  };
  if (classWeightMode !== 'none') report.classWeighting = { mode: classWeightMode, multipliers: classWeightMultipliers };
  return { package: pkg, report, rows: allRows, warnings, elapsedMs };
}

function summarizeMetrics(m) {
  return {
    rows: m.rows, accuracy: m.accuracy, logLoss: m.logLoss, brier: m.brier, macroF1: m.macroF1, ece: m.ece,
    baseline: m.baseline, perClass: m.perClass, confusionMatrix: m.confusionMatrix,
  };
}

// ---------------------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------------------
const BOOLEAN_FLAGS = new Set(['no-simulated', 'quiet', 'help', 'no-report']);

export function parseArgv(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) { args._.push(token); continue; }
    let key = token.slice(2);
    let value;
    const eq = key.indexOf('=');
    if (eq >= 0) { value = key.slice(eq + 1); key = key.slice(0, eq); }
    if (key === 'h') key = 'help';
    if (BOOLEAN_FLAGS.has(key)) {
      args[key] = value === undefined ? true : !(value === 'false' || value === '0');
    } else {
      if (value === undefined) {
        value = argv[++i];
        if (value === undefined) throw new Error(`missing value for --${key}`);
      }
      args[key] = value;
    }
  }
  return args;
}

function numeric(args, key, fallback, { integer = false, min = -Infinity, max = Infinity } = {}) {
  if (args[key] === undefined) return fallback;
  const value = Number(args[key]);
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw new Error(`--${key} must be a${integer ? 'n integer' : ' number'}${min !== -Infinity ? ` >= ${min}` : ''}${max !== Infinity ? ` <= ${max}` : ''} (got ${args[key]})`);
  }
  return value;
}

export function printUsage() {
  const text = [
    'Deuterium v2 pipeline - heuristic mistake-category GBDT + Glicko skill profiles',
    '',
    'TRAIN (default mode):',
    '  node tools/deuterium_pipeline.mjs [--out models/deuterium-model-v2.json] [--data-dir <dir>]',
    '       [--pgn <file>] [--simulated-rows 1800 | --no-simulated] [--sim-weight 0.5] [--class-weight none|balanced|sqrt]',
    '       [--rounds 24] [--depth 2] [--lr 0.15] [--min-leaf 15] [--l2 1.0] [--seed 20261221]',
    '       [--subsample 1.0] [--feature-subsample 1.0] [--label-smoothing 0] [--hard-example-gamma 0]',
    '       [--val-fraction 0.2] [--report <path>] [--no-report] [--dataset-out <path>]',
    '       [--version <str>] [--created-at <iso|null>] [--source-description <text>] [--quiet]',
    '  --quiet suppresses warnings on stderr; the final JSON summary always goes to stdout.',
    '  Without --data-dir/--pgn the bundled small Lichess sample (tools/deuterium_sample_lichess.pgn)',
    '  is used when present; otherwise training is honestly SIMULATED-ONLY.',
    '  --data-dir scans top-level *.pgn files (sorted); real rows are HEURISTIC-labelled.',
    '',
    'FETCH A SMALL PUBLIC SAMPLE (network, Lichess public API; max 100 games):',
    '  node tools/deuterium_pipeline.mjs --fetch-lichess <username> --max-games 24 --perf blitz \\',
    '       --pgn-out tools/deuterium_sample_lichess.pgn',
    '',
    'VALIDATE:  node tools/deuterium_pipeline.mjs --validate <model.json>',
    'PREDICT:   node tools/deuterium_pipeline.mjs --predict <model.json> --features \'[29 numbers]\'',
    '           (or --features-file <json array / {features:[...]}> )',
    'SKILL:     node tools/deuterium_pipeline.mjs --skill-games <games.json> --profiles-dir <dir>',
    '           games: [{playerId, opponentRating, opponentRd, score, simulated?, at?, gameId?}]',
    '           Writes <playerId>.profile.json profiles separately from the global model package.',
    'All writes are atomic; repeated runs overwrite their outputs deterministically.',
    '',
    'Raw features (order): ' + FEATURE_NAMES.join(', '),
    'Classes: ' + CATEGORIES.join(', '),
  ].join('\n');
  console.log(text);
}

function readJsonFile(path, label) {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch (e) { throw new Error(`cannot read ${label} "${path}": ${e.message}`); }
}

async function runValidate(args) {
  const path = args.validate;
  const pkg = readJsonFile(path, 'model package');
  const result = validateModelPackage(pkg);
  let loadable = false, loadError = null;
  if (result.ok) {
    try { loadDeuteriumModel(pkg); loadable = true; } catch (e) { loadError = e.message; }
  }
  const summary = {
    ok: result.ok && loadable,
    valid: result.ok,
    loadable,
    errors: result.errors,
    loadError,
    file: path,
    version: pkg?.version ?? null,
    schemaVersion: pkg?.schemaVersion ?? null,
    featureCount: Array.isArray(pkg?.featureDefs) ? pkg.featureDefs.length : null,
    categories: Array.isArray(pkg?.categories) ? pkg.categories : null,
    treeCount: Array.isArray(pkg?.trees) ? pkg.trees.length : null,
    provenanceKind: pkg?.provenance?.kind ?? null,
    realDataIncluded: pkg?.provenance?.realDataIncluded ?? null,
    primaryValidation: pkg?.validation?.primary ?? null,
  };
  console.log(JSON.stringify(summary));
  return summary.ok ? 0 : 1;
}

function runPredict(args) {
  if (!args.predict) throw new Error('--predict <model.json> is required');
  const model = loadDeuteriumModel(args.predict);
  let features;
  if (args['features-file']) {
    const raw = readJsonFile(args['features-file'], 'features file');
    features = Array.isArray(raw) ? raw : raw?.features;
  } else if (args.features !== undefined) {
    try { features = JSON.parse(args.features); } catch (e) { throw new Error(`--features must be a JSON array: ${e.message}`); }
  } else {
    throw new Error('--predict requires --features <json array> or --features-file <path>');
  }
  const result = model.predictLabel(features);
  console.log(JSON.stringify({
    ok: true, model: model.version, categories: model.categories, features: model.features,
    probabilities: result.probabilities, predicted: result.label, index: result.index, probability: result.probability,
    provenanceKind: model.provenance.kind, realDataIncluded: model.provenance.realDataIncluded,
  }));
  return 0;
}

function runSkill(args) {
  const games = readJsonFile(args['skill-games'], 'calibration games file');
  const list = Array.isArray(games) ? games : games?.games;
  if (!Array.isArray(list)) throw new Error('calibration games file must be a JSON array or {games:[...]}');
  if (!args['profiles-dir']) throw new Error('--profiles-dir <dir> is required with --skill-games');
  const { profiles, summaries } = buildProfilesFromCalibrationGames(list);
  const wrote = [];
  for (const profile of profiles) {
    const safe = profile.playerId.replace(/[^A-Za-z0-9._-]/g, '_') + '.profile.json';
    const outPath = resolve(args['profiles-dir'], safe);
    writeFileAtomic(outPath, JSON.stringify(profile, null, 2) + '\n');
    wrote.push(outPath);
  }
  console.log(JSON.stringify({
    ok: true, wrote, profiles: summaries,
    note: 'Profiles contain Glicko-1 rating/uncertainty from supplied calibration game results. Simulated game counts are tracked separately; simulated results are not evidence of human skill.',
  }));
  return 0;
}

async function runTrainCli(args) {
  const quiet = Boolean(args.quiet);
  const started = performance.now();
  const pgnPaths = [];
  let dataDir = args['data-dir'] || null;
  if (dataDir) {
    if (!existsSync(dataDir) || !statSync(dataDir).isDirectory()) throw new Error(`--data-dir is not an existing directory: ${dataDir}`);
    pgnPaths.push(...listPgnFiles(dataDir));
  }
  if (args.pgn) pgnPaths.push(args.pgn);
  if (!args['data-dir'] && !args.pgn && existsSync(BUNDLED_SAMPLE)) pgnPaths.push(BUNDLED_SAMPLE);
  for (const p of pgnPaths) if (!existsSync(p) || !statSync(p).isFile()) throw new Error(`PGN file not found: ${p}`);
  const pgnSources = readPgnSources(pgnPaths);

  const negativeSim = Boolean(args['no-simulated']);
  const trainOptions = {
    pgnSources,
    seed: numeric(args, 'seed', TRAIN_DEFAULTS.seed, { integer: true }),
    rounds: numeric(args, 'rounds', TRAIN_DEFAULTS.rounds, { integer: true, min: 1, max: 500 }),
    maxDepth: numeric(args, args.depth !== undefined ? 'depth' : 'max-depth', TRAIN_DEFAULTS.maxDepth, { integer: true, min: 1, max: 6 }),
    learningRate: numeric(args, 'lr', TRAIN_DEFAULTS.learningRate, { min: 1e-6, max: 1 }),
    minSamplesLeaf: numeric(args, 'min-leaf', TRAIN_DEFAULTS.minSamplesLeaf, { integer: true, min: 1 }),
    l2: numeric(args, 'l2', TRAIN_DEFAULTS.l2, { min: 0 }),
    minGain: numeric(args, 'min-gain', TRAIN_DEFAULTS.minGain, { min: 0 }),
    simulatedRows: negativeSim ? 0 : numeric(args, 'simulated-rows', TRAIN_DEFAULTS.simulatedRows, { integer: true, min: 0 }),
    simWeight: numeric(args, 'sim-weight', TRAIN_DEFAULTS.simWeight, { min: 1e-9 }),
    classWeight: args['class-weight'] || TRAIN_DEFAULTS.classWeight,
    subsample: numeric(args, 'subsample', TRAIN_DEFAULTS.subsample, { min: 0.05, max: 1 }),
    featureSubsample: numeric(args, 'feature-subsample', TRAIN_DEFAULTS.featureSubsample, { min: 0.05, max: 1 }),
    labelSmoothing: numeric(args, 'label-smoothing', TRAIN_DEFAULTS.labelSmoothing, { min: 0, max: 0.5 }),
    hardExampleGamma: numeric(args, 'hard-example-gamma', TRAIN_DEFAULTS.hardExampleGamma, { min: 0, max: 10 }),
    valFraction: numeric(args, 'val-fraction', TRAIN_DEFAULTS.valFraction, { min: 0.05, max: 0.5 }),
    version: args.version || TRAIN_DEFAULTS.version,
    createdAt: args['created-at'] === undefined ? null : (args['created-at'] === 'null' ? null : args['created-at']),
    sourceDescription: args['source-description'] || null,
  };
  const result = runTrainingPipeline(trainOptions);
  const outPath = args.out || 'models/deuterium-model-v2.json';
  const reportPath = args.report || outPath.replace(/\.json$/i, '') + '.report.json';
  const text = JSON.stringify(result.package, null, 2) + '\n';
  const sha256 = sha256Hex(text);
  writeFileAtomic(outPath, text);

  const elapsedMs = Math.round(performance.now() - started);
  const finalReport = {
    ...result.report,
    out: outPath, report: args['no-report'] ? null : reportPath, bytes: Buffer.byteLength(text), sha256,
    generatedAt: new Date().toISOString(), elapsedMs,
  };
  if (!args['no-report']) writeFileAtomic(reportPath, JSON.stringify(finalReport, null, 2) + '\n');

  if (args['dataset-out']) {
    const dataset = {
      schema: 'deuterium-dataset-export', schemaVersion: 1, featureDefs: FEATURE_DEFS, categories: CATEGORIES,
      provenance: result.package.provenance, rows: result.rows,
    };
    writeFileAtomic(args['dataset-out'], JSON.stringify(dataset, null, 2) + '\n');
  }
  for (const w of result.warnings) if (!quiet) console.error('deuterium_pipeline warning: ' + w);

  const primaryMetrics = result.package.validation[result.package.validation.primary];
  const summary = {
    ok: true,
    out: outPath,
    report: args['no-report'] ? null : reportPath,
    datasetOut: args['dataset-out'] || null,
    sha256,
    bytes: Buffer.byteLength(text),
    modelVersion: result.package.version,
    rows: finalReport.rows,
    provenance: {
      kind: result.package.provenance.kind, realDataIncluded: result.package.provenance.realDataIncluded,
      realRows: result.package.provenance.realRows, simulatedRows: result.package.provenance.simulatedRows,
    },
    primary: result.package.validation.primary,
    validation: primaryMetrics ? {
      rows: primaryMetrics.rows, accuracy: primaryMetrics.accuracy, logLoss: primaryMetrics.logLoss,
      macroF1: primaryMetrics.macroF1, ece: primaryMetrics.ece, baseline: primaryMetrics.baseline,
    } : null,
    validationSimulated: result.package.validation.simulated ? {
      rows: result.package.validation.simulated.rows, accuracy: result.package.validation.simulated.accuracy,
      logLoss: result.package.validation.simulated.logLoss,
    } : null,
    boosting: finalReport.boosting,
    warnings: result.warnings,
    elapsedMs,
  };
  // The JSON summary always goes to stdout (machine-readable); --quiet only silences
  // warnings on stderr.
  console.log(JSON.stringify(summary));
  return 0;
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgv(argv);
  if (args.help) { printUsage(); return 0; }
  if (args['fetch-lichess']) {
    const out = args['pgn-out'] || 'tools/deuterium_sample_lichess.pgn';
    const result = await fetchLichessPgn({
      username: args['fetch-lichess'],
      maxGames: numeric(args, 'max-games', 20, { integer: true, min: 1, max: 100 }),
      perf: args.perf || 'blitz',
      outPath: out,
    });
    console.log(JSON.stringify(result));
    return 0;
  }
  if (args.validate) return runValidate(args);
  if (args.predict) return runPredict(args);
  if (args['skill-games']) return runSkill(args);
  return runTrainCli(args);
}

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  main().then((code) => { process.exitCode = code; }).catch((error) => {
    console.error('deuterium_pipeline error: ' + (error && error.message ? error.message : String(error)));
    process.exitCode = 1;
  });
}
