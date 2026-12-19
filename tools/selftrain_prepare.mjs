// LLM-technique integration for the self-training pipeline (prepare stage):
// side-to-move WDL labels + curriculum-weighted sampling (curriculum-aware
// sampling) + prioritized-replay sampling probabilities. Outputs training
// examples with sampleWeight and replayProbability.
import { labelRecords } from './dataset_labels.mjs';
import { curriculumWeights } from './curriculum_weights.mjs';
import { PrioritizedReplay } from './replay_priorities.mjs';
import { lrAt } from './warm_start.mjs';
import { adaptLossWeights } from './adaptive_loss_weights.mjs';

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
