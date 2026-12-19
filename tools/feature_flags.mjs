// Feature flags for the advanced training-acceleration techniques
// (Training Acceleration Prompt §3: "behind feature flags only after a stable
// baseline exists"). Everything is OFF by default.
//
// Enable with env TRITIUM_FLAG_<NAME>=1 (name upper-snake), e.g.
// TRITIUM_FLAG_AUXILIARY_OBJECTIVES=1.

export const ADVANCED_FLAGS = Object.freeze({
  auxiliaryObjectives: false,     // auxiliary learning objectives (WDL, future eval, ...)
  activeLearning: false,
  metaLearning: false,
  populationBasedTraining: false,
  continualLearning: false,
  adversarialSelfPlay: false,
  targetedSearchControl: false,
  adaptiveLossWeighting: false,
  multiFidelity: false,
  quantizationAwareTraining: false,
});

export function envName(flag) {
  return 'TRITIUM_FLAG_' + flag.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();
}

export function flagEnabled(flag, env = process.env) {
  if (!(flag in ADVANCED_FLAGS)) throw new Error('unknown flag: ' + flag);
  const v = env[envName(flag)];
  if (v === undefined || v === '') return ADVANCED_FLAGS[flag];
  return v === '1' || v === 'true' || v === 'TRUE' || v === 'on';
}

export function enabledFlags(env = process.env) {
  const out = {};
  for (const f of Object.keys(ADVANCED_FLAGS)) out[f] = flagEnabled(f, env);
  return out;
}
