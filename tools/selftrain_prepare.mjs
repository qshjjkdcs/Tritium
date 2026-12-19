// LLM-technique integration for the self-training pipeline (prepare stage):
// side-to-move WDL labels + curriculum-weighted sampling (curriculum-aware
// sampling, LLM technique #39/#6). Outputs training examples with sampleWeight.
import { labelRecords } from './dataset_labels.mjs';
import { curriculumWeights } from './curriculum_weights.mjs';

export function prepareTraining(records, metas, { focus = {}, floor = 0.2 } = {}) {
  const labeled = labelRecords(records, metas);
  const cw = curriculumWeights(labeled, { focus, floor });
  const n = labeled.length;
  const examples = labeled.map((r, i) => ({ ...r, sampleWeight: n ? cw.weights[i] * n : 0 }));
  return { examples, phaseCounts: cw.phaseCounts, phases: cw.phases };
}
