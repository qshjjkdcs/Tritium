// LLM-technique integration for the self-training pipeline (prepare stage):
// side-to-move WDL labels + curriculum-weighted sampling (curriculum-aware
// sampling) + prioritized-replay sampling probabilities. Outputs training
// examples with sampleWeight and replayProbability.
import { labelRecords } from './dataset_labels.mjs';
import { curriculumWeights } from './curriculum_weights.mjs';
import { PrioritizedReplay } from './replay_priorities.mjs';
import { lrAt } from './warm_start.mjs';
import { adaptLossWeights } from './adaptive_loss_weights.mjs';
import { selectForLabeling } from './active_learning.mjs';
import { wdlTarget, normalizedEntropy, expectedScore } from './auxiliary_targets.mjs';
import { successiveHalving } from './successive_halving.mjs';
import { PopulationBasedTraining } from './population_based.mjs';
import { updateOpponentWeights } from './adversarial_selfplay.mjs';

export function prepareTraining(records, metas,
  { focus = {}, floor = 0.2, alpha = 0.6, beta = 0.4, uniformFraction = 0.1 } = {}) {
  const labeled = labelRecords(records, metas);
  const cw = curriculumWeights(labeled, { focus, floor });
  const n = labeled.length;
  const examples = labeled.map((r, i) => ({ ...r, sampleWeight: n ? cw.weights[i] * n : 0 }));
  const replay = new PrioritizedReplay({ alpha, beta, uniformFraction });
  for (const e of examples) replay.add(e, e.sampleWeight);
  const probs = replay.probabilities();
  examples.forEach((e, i) => { e.replayProbability = probs[i] || 0; });
  return { examples, phaseCounts: cw.phaseCounts, phases: cw.phases, replay };
}

// Warm-start learning-rate recipe (linear warmup + cosine decay): key samples.
export function warmStartRecipe({ totalSteps = 10000, baseLr = 1e-3, warmupSteps = 100, minLrFraction = 0.1 } = {}) {
  const p = { baseLr, warmupSteps, totalSteps, minLrFraction };
  return { ...p, samples: [0, Math.floor(warmupSteps / 2), warmupSteps, Math.floor(totalSteps / 2), totalSteps - 1].map(s => ({ step: s, lr: lrAt(s, p) })) };
}

export const INITIAL_LOSS_WEIGHTS = Object.freeze({ value: 1, policy: 1 });

// Wrapper for the trainer's per-epoch weight update (adaptive loss weighting).
export function nextLossWeights(weights, validationLoss, opts) {
  return adaptLossWeights(weights, validationLoss, opts);
}

// Active-learning candidate features derived from self-play records
// (no model is trained yet, so uncertainty comes from draw proximity and
// novelty from game ply).
export function activeLearningCandidates(examples) {
  return examples.map((e, i) => ({
    i,
    uncertainty: Math.max(0, 1 - Math.abs((e.target ?? 0.5) - 0.5) * 2),
    disagreement: 0,
    novelty: Math.min(1, (e.ply ?? 0) / 60),
    expectedValue: Math.min(1, Math.max(0, (e.sampleWeight ?? 1) / 2))
  }));
}

export function selectActiveLearning(examples, k, opts = {}) {
  return selectForLabeling(activeLearningCandidates(examples), k, opts);
}

// Auxiliary targets from a teacher's white-perspective score (training-only
// heads): WDL vector, normalised entropy, expected score.
export function auxiliaryTargets(teacherWhiteCp) {
  const wdl = wdlTarget(teacherWhiteCp);
  return { wdl, entropy: normalizedEntropy(wdl), expected: expectedScore(wdl) };
}

// Successive-halving (multi-fidelity) screening plan for candidate configs.
export function multiFidelityPlan(candidates = 12, opts = {}) {
  return successiveHalving(candidates, opts);
}

// Population-based training seed: 4 small hyperparameter variants.
export function pbtPopulation() {
  return [1e-3, 5e-4, 2e-3, 1.5e-3].map(lr => ({ lr, warmupSteps: 100 }));
}

export { PopulationBasedTraining };

// Adversarial self-play: opponent weights from results (harder opponents get
// more weight). results: { [id]: {wins, losses, draws} }.
export function opponentWeightsFromResults(results, opts) {
  return updateOpponentWeights({}, results, opts);
}

// Teacher distillation: attach soft WDL targets (teacher white-perspective cp)
// to examples. teacherCp[i] aligns with examples[i].
export function distillationTargets(examples, teacherCp = []) {
  return examples.map((e, i) => ({ ...e, teacherWdl: wdlTarget(Number.isFinite(teacherCp[i]) ? teacherCp[i] : 0) }));
}
