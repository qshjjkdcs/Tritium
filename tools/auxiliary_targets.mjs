// Auxiliary learning objective targets (Training Acceleration Prompt §3,
// advanced; feature flag `auxiliaryObjectives`, off by default).
//
// Training-only heads: WDL vector from a teacher's white-perspective cp,
// normalised Shannon entropy of a predicted distribution (calibrated
// uncertainty signal), expected score.

import { wdlFromWhiteCp } from './teacher_scores.mjs';

export function wdlTarget(teacherWhiteCp) {
  const w = wdlFromWhiteCp(teacherWhiteCp);
  return [w.win, w.draw, w.loss];
}

export function normalizedEntropy(probabilities) {
  const ps = probabilities.filter(p => p > 0);
  const n = probabilities.length;
  if (n <= 1) return 0;
  let h = 0;
  for (const p of ps) h -= p * Math.log(p);
  return h / Math.log(n);
}

export function expectedScore([win, draw, loss]) {
  return win + 0.5 * draw;
}
