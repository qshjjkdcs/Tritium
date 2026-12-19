// LLM-technique integration for the self-training pipeline (prepare stage):
// side-to-move WDL labels + curriculum-weighted sampling (curriculum-aware
// sampling) + prioritized-replay sampling probabilities. Outputs training
// examples with sampleWeight and replayProbability.
import { labelRecords } from './dataset_labels.mjs';
import { curriculumWeights } from './curriculum_weights.mjs';
import { PrioritizedReplay } from './replay_priorities.mjs';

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
