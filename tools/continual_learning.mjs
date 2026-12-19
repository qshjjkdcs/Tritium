// Continual learning v1 (advanced technique, behind the continualLearning flag,
// default off): a replay mix with old data, a forgetting metric and a small
// EWC-style penalty so updated parameters stay near earlier anchors.

export function replayMix({ newSamples, oldSamples, oldFraction = 0.2 }) {
  if (!(newSamples >= 0) || !(oldSamples >= 0)) throw new Error('samples must be >= 0');
  if (!(oldFraction >= 0 && oldFraction < 1)) throw new Error('oldFraction must be in [0,1)');
  if (!newSamples && !oldSamples) return { newCount: 0, oldCount: 0 };
  // oldFraction is the old share of the resulting mix: old/(new+old).
  const wantedOld = Math.round(newSamples * oldFraction / (1 - oldFraction));
  const oldCount = Math.min(oldSamples, wantedOld);
  return { newCount: newSamples, oldCount };
}

export function forgetting({ before = [], after = [] } = {}) {
  if (before.length !== after.length) throw new Error('metric arrays must match');
  if (!before.length) return 0;
  let s = 0;
  for (let i = 0; i < before.length; i++) s += Math.abs(after[i] - before[i]);
  return s / before.length;
}

export function ewcPenalty(params, anchors, fisher, lambda = 1) {
  if (params.length !== anchors.length || params.length !== fisher.length) throw new Error('parameter arrays must match');
  let s = 0;
  for (let i = 0; i < params.length; i++) { const d = params[i] - anchors[i]; s += fisher[i] * d * d; }
  return lambda * s;
}
