// Xenon runtime policy library — pure JS, no ML runtime, engine, network or filesystem dependency.
//
// A Xenon policy package is a small versioned JSON document. The only model family in
// schema v1 is a gradient-boosted regression tree (GBDT) that predicts the expected
// marginal benefit ("benefit", in documented utility units) of granting the next extra
// search window from features that are available *before* that window is searched.
// `burst` is chosen when predictedBenefit > model.decisionThreshold, otherwise `stop`.
//
// Runtime usage (Fusion worker):
//   import { loadPolicy, fenPhase, contextFromBaseSearch, decide } from './xenon_policy.mjs';
//   const policy = loadPolicy(readFileSync(policyPath, 'utf8'));   // validates once
//   // base = traced UCI data for the cheap search that has already finished:
//   //   { nodes, scoreCp, iterations: [{ depth, scoreCp, pv: [...uci moves] }, ...] }
//   const context = contextFromBaseSearch({
//     phase: fenPhase(fen).phase,
//     budget: { base: baseDepth, extra: extraDepthRequested },
//     base,
//   });
//   const { action, predictedBenefit, fallbackUsed } = decide(policy, context);
//   // action === 'burst'  -> grant allowed extra budget (burst cap, never above it)
//   // action === 'stop'   -> keep the base search result
//
// `decide` / `evaluatePolicy` never throw on malformed *input*: they return the package's
// documented fallback (stop) with fallbackUsed=true. Malformed or unsupported *packages*
// are rejected by loadPolicy/validatePolicy.

export const POLICY_FORMAT = 'xenon-policy';
export const POLICY_SCHEMA_VERSION = 1;
export const MODEL_VERSION = 'xenon-policy-v1';
export const PREDICTOR_VERSION = 'xenon-policy-js-v1';
export const FEATURE_SCHEMA = 'xenon-features-v1';
export const BUDGET_MODES = Object.freeze(['depth', 'movetime', 'nodes']);

// Order is part of the feature schema. Model tree nodes index into this array.
export const FEATURE_NAMES = Object.freeze([
  'phase',              // static material phase in [0,1], 1 = all non-pawn material present
  'budgetBase',         // base budget value: depth plies, movetime ms, or nodes
  'budgetExtra',        // extra budget offered by the burst window, in the same unit
  'currentDepth',       // depth of the last completed base-search iteration
  'baseNodesLog1p',     // ln(1 + nodes spent by the base search) — cost already paid
  'evalDeltaAbs',       // |final base score − previous iteration base score|, cp
  'meanEvalDeltaCp',    // mean |score change| across all base iteration transitions, cp
  'pvInstability',      // fraction of base iteration transitions whose full PV changed [0,1]
  'lastMoveChanged',    // 1 if final base best move differs from previous iteration's, else 0
  'baseScoreAbs',       // |final base score| in cp-equivalent units (mates map to ~100000)
]);

// Raw runtime context keys consumed by extractFeatureVector. All must be finite numbers;
// `baseNodes` is transformed with log1p into `baseNodesLog1p`.
export const CONTEXT_KEYS = Object.freeze([
  'phase', 'budgetBase', 'budgetExtra', 'currentDepth', 'baseNodes',
  'evalDeltaAbs', 'meanEvalDeltaCp', 'pvInstability', 'lastMoveChanged', 'baseScoreAbs',
]);

export const PREPROCESSING = Object.freeze({
  baseNodesLog1p: Object.freeze({ op: 'log1p', input: 'baseNodes' }),
});

export class PolicyValidationError extends Error {
  constructor(errors) {
    const list = Array.isArray(errors) ? errors : [String(errors)];
    super('Invalid Xenon policy: ' + list.slice(0, 6).join('; ') +
      (list.length > 6 ? ` (+${list.length - 6} more)` : ''));
    this.name = 'PolicyValidationError';
    this.errors = list;
  }
}

function isRecord(x) {
  return x !== null && typeof x === 'object' && !Array.isArray(x);
}
function isFiniteNumber(x) {
  return typeof x === 'number' && Number.isFinite(x);
}
function isPlainObject(x) {
  if (!isRecord(x)) return false;
  const p = Object.getPrototypeOf(x);
  return p === Object.prototype || p === null;
}

// --- Static position phase -------------------------------------------------
// Phase = non-pawn material / 24 (initial non-pawn material: N=1 B=1 R=2 Q=4 per piece).
// It is intentionally cheap and static (derived from the FEN only); it is a material
// phase proxy, not an opening-book or move-counter judgement.
export function fenPhase(fen) {
  if (typeof fen !== 'string') throw new TypeError('fen must be a string');
  const placement = fen.trim().split(/\s+/)[0];
  if (!placement) throw new TypeError('fen has no piece placement');
  const ranks = placement.split('/');
  if (ranks.length !== 8) throw new TypeError('fen placement must contain 8 ranks');
  const values = { n: 1, b: 1, r: 2, q: 4 };
  let material = 0;
  for (const rank of ranks) {
    let squares = 0;
    for (const ch of rank) {
      if (ch >= '1' && ch <= '8') { squares += Number(ch); continue; }
      const lower = ch.toLowerCase();
      if (!'pnbrqk'.includes(lower)) throw new TypeError('unknown piece in fen placement: ' + ch);
      squares += 1;
      if (lower in values) material += values[lower];
    }
    if (squares !== 8) throw new TypeError('fen rank does not describe 8 squares');
  }
  const phase = Math.min(1, material / 24);
  const phaseBucket = phase >= 0.75 ? 'opening' : phase >= 0.25 ? 'middlegame' : 'endgame';
  return { phase, phaseBucket, material };
}

// --- Feature extraction ----------------------------------------------------
export function extractFeatureVector(context) {
  if (!isRecord(context)) throw new TypeError('feature context must be an object');
  const v = {};
  for (const key of CONTEXT_KEYS) {
    const value = context[key];
    if (!isFiniteNumber(value)) throw new TypeError(`feature context.${key} must be a finite number`);
    v[key] = value;
  }
  if (v.phase < 0 || v.phase > 1) throw new RangeError('feature context.phase must be in [0,1]');
  if (v.baseNodes < 0) throw new RangeError('feature context.baseNodes must be >= 0');
  return [
    v.phase,
    v.budgetBase,
    v.budgetExtra,
    v.currentDepth,
    Math.log1p(v.baseNodes),
    v.evalDeltaAbs,
    v.meanEvalDeltaCp,
    v.pvInstability,
    v.lastMoveChanged,
    v.baseScoreAbs,
  ];
}

// Build the runtime feature context from the base search trace only (everything here
// is known after the cheap base search and before any burst budget is granted).
// `base` may be a full pipeline SearchResult or a minimal runtime trace with
// {nodes, scoreCp, iterations:[{depth, scoreCp, pv:[...uci moves]}, ...]}.
export function contextFromBaseSearch({ phase, budget, base }) {
  if (!Number.isFinite(phase)) throw new TypeError('phase must be finite');
  if (!budget || !Number.isFinite(budget.base) || !Number.isFinite(budget.extra))
    throw new TypeError('budget.base and budget.extra must be finite');
  if (!base || !Array.isArray(base.iterations) || base.iterations.length === 0)
    throw new TypeError('base search needs iterations');
  const iterations = base.iterations;
  const last = iterations[iterations.length - 1];
  if (!Number.isFinite(base.nodes) || base.nodes < 0) throw new TypeError('base.nodes must be a finite number >= 0');
  if (!Number.isFinite(base.scoreCp)) throw new TypeError('base.scoreCp must be finite');
  if (!Number.isFinite(last.depth) || !Number.isFinite(last.scoreCp) || !Array.isArray(last.pv) || last.pv.length === 0)
    throw new TypeError('base iterations need depth, scoreCp and pv');
  let transitions = 0, pvChanges = 0, absSum = 0;
  for (let i = 1; i < iterations.length; i++) {
    const prev = iterations[i - 1], cur = iterations[i];
    if (!Number.isFinite(prev.scoreCp) || !Number.isFinite(cur.scoreCp) ||
        !Array.isArray(prev.pv) || !Array.isArray(cur.pv)) throw new TypeError('base iterations are malformed');
    let pvChanged = prev.pv.length !== cur.pv.length;
    if (!pvChanged) for (let k = 0; k < prev.pv.length; k++) if (prev.pv[k] !== cur.pv[k]) { pvChanged = true; break; }
    transitions++;
    if (pvChanged) pvChanges++;
    absSum += Math.abs(cur.scoreCp - prev.scoreCp);
  }
  let evalDeltaAbs = 0, lastMoveChanged = 0;
  if (transitions > 0) {
    const prev = iterations[iterations.length - 2];
    evalDeltaAbs = Math.abs(last.scoreCp - prev.scoreCp);
    lastMoveChanged = last.pv[0] !== prev.pv[0] ? 1 : 0;
  }
  return {
    phase,
    budgetBase: budget.base,
    budgetExtra: budget.extra,
    currentDepth: last.depth,
    baseNodes: base.nodes,
    evalDeltaAbs,
    meanEvalDeltaCp: transitions > 0 ? absSum / transitions : 0,
    pvInstability: transitions > 0 ? pvChanges / transitions : 0,
    lastMoveChanged,
    baseScoreAbs: Math.abs(base.scoreCp),
  };
}

export function featureVectorFromBaseSearch(args) {
  return extractFeatureVector(contextFromBaseSearch(args));
}

// --- Package validation ----------------------------------------------------
export function validatePolicy(pkg) {
  const errors = [];
  const err = (msg) => errors.push(msg);
  if (!isPlainObject(pkg)) return ['package must be a JSON object'];

  if (pkg.format !== POLICY_FORMAT) err(`format must be "${POLICY_FORMAT}"`);
  if (pkg.schemaVersion !== POLICY_SCHEMA_VERSION)
    err(`unsupported schemaVersion ${JSON.stringify(pkg.schemaVersion)} (supported: ${POLICY_SCHEMA_VERSION})`);
  if (typeof pkg.modelVersion !== 'string' || !pkg.modelVersion.trim())
    err('modelVersion must be a non-empty string');

  if (!isPlainObject(pkg.compatibility)) {
    err('compatibility must be an object');
  } else {
    const c = pkg.compatibility;
    if (c.predictor !== PREDICTOR_VERSION)
      err(`unsupported compatibility.predictor ${JSON.stringify(c.predictor)} (supported: ${PREDICTOR_VERSION})`);
    if (c.featureSchema !== FEATURE_SCHEMA)
      err(`unsupported compatibility.featureSchema ${JSON.stringify(c.featureSchema)} (supported: ${FEATURE_SCHEMA})`);
    if (!Array.isArray(c.budgetModes) || c.budgetModes.length === 0 ||
        c.budgetModes.some((m) => !BUDGET_MODES.includes(m))) {
      err(`compatibility.budgetModes must be a non-empty array drawn from ${BUDGET_MODES.join(', ')}`);
    }
  }

  if (!Array.isArray(pkg.features) || pkg.features.length !== FEATURE_NAMES.length ||
      pkg.features.some((f, i) => f !== FEATURE_NAMES[i])) {
    err(`features must equal the supported feature schema (${FEATURE_NAMES.join(', ')})`);
  }

  const model = pkg.model;
  if (!isPlainObject(model)) {
    err('model must be an object');
  } else {
    if (model.type !== 'gbdt') err('model.type must be "gbdt" (schema v1 supports only gbdt)');
    if (model.target !== 'benefit') err('model.target must be "benefit"');
    if (model.loss !== 'squared_error') err('model.loss must be "squared_error"');
    if (model.decisionRule !== 'burst_if_predicted_benefit_gt_threshold')
      err('model.decisionRule is unsupported');
    if (!isFiniteNumber(model.baseScore)) err('model.baseScore must be a finite number');
    if (!isFiniteNumber(model.learningRate) || model.learningRate <= 0 || model.learningRate > 1)
      err('model.learningRate must be in (0,1]');
    if (!isFiniteNumber(model.decisionThreshold)) err('model.decisionThreshold must be a finite number');

    if (!isPlainObject(model.predictionClip) ||
        !isFiniteNumber(model.predictionClip.min) || !isFiniteNumber(model.predictionClip.max) ||
        model.predictionClip.min > model.predictionClip.max) {
      err('model.predictionClip must be {min,max} finite numbers with min <= max');
    }
    if (!isPlainObject(model.fallback) ||
        !['stop', 'burst'].includes(model.fallback.action) ||
        !isFiniteNumber(model.fallback.predictedBenefit)) {
      err('model.fallback must be {action:"stop"|"burst", predictedBenefit: finite number}');
    }

    if (!Array.isArray(model.trees)) {
      err('model.trees must be an array');
    } else if (model.trees.length > 512) {
      err('model.trees is too large (max 512)');
    } else {
      model.trees.forEach((tree, t) => validateTreeNode(tree, `model.trees[${t}]`, 0, { nodes: 0 }, err));
    }
  }

  if (pkg.heldOut !== undefined && !isPlainObject(pkg.heldOut))
    err('heldOut must be an object when present');
  if (pkg.training !== undefined && !isPlainObject(pkg.training))
    err('training must be an object when present');
  if (pkg.labels !== undefined && !isPlainObject(pkg.labels))
    err('labels must be an object when present');

  return errors;
}

function validateTreeNode(node, path, depth, stats, err) {
  if (depth > 14) { err(`${path} exceeds maximum tree depth 14`); return; }
  if (++stats.nodes > 1024) { err(`${path} exceeds maximum 1024 nodes per tree`); return; }
  if (!isPlainObject(node)) { err(`${path} must be an object`); return; }
  const hasValue = Object.prototype.hasOwnProperty.call(node, 'value');
  const hasSplit = ['feature', 'threshold', 'left', 'right'].some((k) => Object.prototype.hasOwnProperty.call(node, k));
  if (hasValue && hasSplit) { err(`${path} cannot be both a leaf and a split node`); return; }
  if (hasValue) {
    if (!isFiniteNumber(node.value) || Math.abs(node.value) > 1e6)
      err(`${path}.value must be a finite number with |value| <= 1e6`);
    return;
  }
  if (!hasSplit) { err(`${path} must be a leaf {value} or a split node`); return; }
  if (!Number.isInteger(node.feature) || node.feature < 0 || node.feature >= FEATURE_NAMES.length)
    err(`${path}.feature must be an integer feature index in [0,${FEATURE_NAMES.length - 1}]`);
  if (!isFiniteNumber(node.threshold)) err(`${path}.threshold must be a finite number`);
  validateTreeNode(node.left, `${path}.left`, depth + 1, stats, err);
  validateTreeNode(node.right, `${path}.right`, depth + 1, stats, err);
}

// Parse text (or accept an already-parsed package), then validate strictly.
export function loadPolicy(source) {
  let pkg = source;
  if (typeof source === 'string') {
    try { pkg = JSON.parse(source); }
    catch (e) { throw new PolicyValidationError(['package is not valid JSON: ' + e.message]); }
  }
  const errors = validatePolicy(pkg);
  if (errors.length) throw new PolicyValidationError(errors);
  return pkg;
}

export function isBudgetModeCompatible(policy, budgetMode) {
  return Boolean(policy && policy.compatibility && Array.isArray(policy.compatibility.budgetModes) &&
    policy.compatibility.budgetModes.includes(budgetMode));
}

export function assertBudgetModeCompatible(policy, budgetMode) {
  if (!isBudgetModeCompatible(policy, budgetMode))
    throw new Error(`Xenon policy does not support budget mode "${budgetMode}" ` +
      `(supports: ${policy?.compatibility?.budgetModes?.join(', ')})`);
  return true;
}

// --- Prediction -------------------------------------------------------------
function treeValue(tree, x) {
  let node = tree;
  while (node.value === undefined) {
    node = x[node.feature] <= node.threshold ? node.left : node.right;
  }
  return node.value;
}

// Raw model value before thresholding. Assumes `policy` passed validation.
export function modelBenefit(policy, vector) {
  const m = policy.model;
  let sum = m.baseScore;
  for (let i = 0; i < m.trees.length; i++) sum += m.learningRate * treeValue(m.trees[i], vector);
  if (sum < m.predictionClip.min) sum = m.predictionClip.min;
  if (sum > m.predictionClip.max) sum = m.predictionClip.max;
  return sum;
}

// `input` may be a raw feature vector (numbers in FEATURE_NAMES order) or a runtime
// context object (CONTEXT_KEYS). Any missing/non-finite input falls back safely.
export function evaluatePolicy(policy, input) {
  const m = policy.model;
  const fallback = () => ({
    predictedBenefit: m.fallback.predictedBenefit,
    action: m.fallback.action,
    threshold: m.decisionThreshold,
    fallbackUsed: true,
  });
  let vector;
  try {
    vector = Array.isArray(input) ? input : extractFeatureVector(input);
  } catch {
    return fallback();
  }
  if (vector.length !== FEATURE_NAMES.length ||
      !vector.every((v) => typeof v === 'number' && Number.isFinite(v))) return fallback();
  const predictedBenefit = modelBenefit(policy, vector);
  const action = predictedBenefit > m.decisionThreshold ? 'burst' : 'stop';
  return { predictedBenefit, action, threshold: m.decisionThreshold, fallbackUsed: false };
}

export function decide(policy, input) {
  return evaluatePolicy(policy, input);
}

export function predictBenefit(policy, input) {
  return evaluatePolicy(policy, input).predictedBenefit;
}

export function shouldBurst(policy, input) {
  return evaluatePolicy(policy, input).action === 'burst';
}
