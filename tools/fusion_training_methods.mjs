// Fusion integration of existing LLM-inspired training helpers.
// The helpers themselves live in curriculum_weights.mjs, replay_priorities.mjs,
// warm_start.mjs, adaptive_loss_weights.mjs and auxiliary_targets.mjs; this
// module composes them into deterministic, measurable trainer inputs.
import { curriculumWeights, gamePhase } from './curriculum_weights.mjs';
import { PrioritizedReplay } from './replay_priorities.mjs';
import { lrAt } from './warm_start.mjs';
import { adaptLossWeights } from './adaptive_loss_weights.mjs';

export const TRAINING_METHOD_DEFAULTS = Object.freeze({
  curriculumFocus: Object.freeze({ endgame: 1.5 }),
  curriculumFloor: 0.2,
  priorityAlpha: 0.6,
  priorityBeta: 0.4,
  priorityUniformFraction: 0.1,
  evalWeight: 1.0,
  wdlWeight: 0.1,
  lrWarmupSteps: 1,
  lrTotalSteps: 100,
  lrMinFraction: 0.2,
  amp: 'off',
});

function finiteNonNegative(v) { return v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0; }

// Combine curriculum phase weights (uniform floor) with capped prioritized
// replay importance weights derived from the previous cycle's per-row errors.
// Every train row is kept (no rows are dropped); output weights have mean 1.
export function computeSampleWeights(rows, opts = {}) {
  const focus = opts.focus || TRAINING_METHOD_DEFAULTS.curriculumFocus;
  const floor = opts.floor ?? TRAINING_METHOD_DEFAULTS.curriculumFloor;
  const alpha = opts.alpha ?? TRAINING_METHOD_DEFAULTS.priorityAlpha;
  const beta = opts.beta ?? TRAINING_METHOD_DEFAULTS.priorityBeta;
  const uniformFraction = opts.uniformFraction ?? TRAINING_METHOD_DEFAULTS.priorityUniformFraction;
  const n = rows.length;
  if (!n) return { weights: [], phases: [], phaseCounts: {}, curriculumWeightMean: 0, priorityMean: 0, hardRows: 0, defaultPriority: 1 };
  const cw = curriculumWeights(rows, { focus, floor });
  const errs = rows.map(r => finiteNonNegative(r.lastAbsError) ? Number(r.lastAbsError) : null);
  const known = errs.filter(e => e !== null).sort((a, b) => a - b);
  const median = known.length ? known[Math.floor(known.length / 2)] : 1;
  const defaultPriority = Math.max(1e-3, median > 0 ? median : 1);
  const replay = new PrioritizedReplay({ alpha, beta, uniformFraction });
  rows.forEach((r, i) => replay.add(i, errs[i] === null ? defaultPriority : Math.max(1e-3, errs[i])));
  const q = replay.probabilities();
  const importanceRaw = q.map(p => Math.pow(Math.max(1e-300, n * p), -beta));
  const impMean = importanceRaw.reduce((a, b) => a + b, 0) / n;
  let weights = cw.weights.map((w, i) => w * n * (importanceRaw[i] / (impMean || 1)));
  const wMean = weights.reduce((a, b) => a + b, 0) / n;
  if (wMean > 0) weights = weights.map(w => w / wMean);
  const errKnown = known.length;
  const hardRows = errs.filter(e => e !== null && e > median).length;
  return {
    weights, phases: cw.phases, phaseCounts: cw.phaseCounts,
    curriculumWeightMean: cw.weights.reduce((a, b) => a + b, 0) / n * n,
    priorityMean: errorsMean(errs.filter(e => e !== null), defaultPriority),
    hardRows, rowsWithStoredError: errKnown, defaultPriority,
    phaseWeights: phaseWeightSummary(weights, cw.phases),
  };
}
function errorsMean(arr, fallback) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : fallback; }
function phaseWeightSummary(weights, phases) {
  const out = {};
  for (let i = 0; i < weights.length; ++i) {
    const p = phases[i];
    if (!out[p]) out[p] = { total: 0, count: 0 };
    out[p].total += weights[i]; out[p].count++;
  }
  for (const p of Object.keys(out)) out[p] = { meanWeight: out[p].total / out[p].count, rows: out[p].count };
  return out;
}

export function phaseOfRow(row) { return row.phase || gamePhase(row.fen); }

// step is zero-based completed-epoch count. Default warmupSteps=1 gives the
// base LR on the first two steps, then cosine decay to minFraction*baseLr.
export function nextLearningRate(step, opts = {}) {
  const baseLr = opts.baseLr ?? 0.001;
  return lrAt(Math.max(0, step), {
    baseLr,
    warmupSteps: opts.warmupSteps ?? TRAINING_METHOD_DEFAULTS.lrWarmupSteps,
    totalSteps: opts.totalSteps ?? TRAINING_METHOD_DEFAULTS.lrTotalSteps,
    minLrFraction: opts.minLrFraction ?? TRAINING_METHOD_DEFAULTS.lrMinFraction,
  });
}

// Adaptive task weights: a task whose validation loss lags the other receives
// more weight next cycle (bounded and total-preserving via adaptLossWeights).
export function nextTaskLossWeights(current, validation, opts = {}) {
  const evalWeight = current && finiteNonNegative(current.eval) ? Number(current.eval) : TRAINING_METHOD_DEFAULTS.evalWeight;
  const wdlWeight = current && finiteNonNegative(current.wdl) ? Number(current.wdl) : TRAINING_METHOD_DEFAULTS.wdlWeight;
  if (!wdlWeight || !validation || !finiteNonNegative(validation.wdl) || !finiteNonNegative(validation.mse)) {
    return { eval: evalWeight, wdl: wdlWeight };
  }
  const next = adaptLossWeights({ eval: evalWeight, wdl: wdlWeight }, { eval: Number(validation.mse), wdl: Number(validation.wdl) }, opts);
  return { eval: next.eval, wdl: next.wdl };
}

export function trainingMethodSummary({ amp = 'off', focus = TRAINING_METHOD_DEFAULTS.curriculumFocus } = {}) {
  return {
    curriculumLearning: { enabled: true, focus, uniformFloor: TRAINING_METHOD_DEFAULTS.curriculumFloor, helper: 'curriculum_weights.mjs' },
    prioritizedReplayHardExamples: { enabled: true, alpha: TRAINING_METHOD_DEFAULTS.priorityAlpha, beta: TRAINING_METHOD_DEFAULTS.priorityBeta,
      uniformFraction: TRAINING_METHOD_DEFAULTS.priorityUniformFraction, prioritySource: 'previous-cycle absolute eval error', helper: 'replay_priorities.mjs' },
    auxiliaryWdlObjective: { enabled: true, weight: TRAINING_METHOD_DEFAULTS.wdlWeight, helper: 'auxiliary_targets.mjs' },
    adaptiveLossWeighting: { enabled: true, helper: 'adaptive_loss_weights.mjs' },
    adaptiveLearningRate: { enabled: true, schedule: 'warmup+cosine', warmupSteps: TRAINING_METHOD_DEFAULTS.lrWarmupSteps,
      totalSteps: TRAINING_METHOD_DEFAULTS.lrTotalSteps, minFraction: TRAINING_METHOD_DEFAULTS.lrMinFraction, helper: 'warm_start.mjs' },
    precomputedSparseIndices: { enabled: true }, mixedPrecision: amp, labelStoreDedupAndResume: true,
  };
}
