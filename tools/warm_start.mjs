// Warm-start / incremental training helpers (Training Acceleration Prompt §2.5).
//
// A checkpoint may only be reused when the architecture/feature schema is
// compatible; this module gives a canonical signature for that check and a
// simple warmup + cosine learning-rate schedule for controlled fine-tuning.

import { createHash } from 'node:crypto';

function canonical(v) {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
  }
  return JSON.stringify(v);
}

export function architectureSignature(spec) {
  return createHash('sha1').update(canonical(spec)).digest('hex');
}

export function canWarmStart(prevSpec, nextSpec) {
  return architectureSignature(prevSpec) === architectureSignature(nextSpec);
}

// Linear warmup then cosine decay to minLr (fraction of baseLr).
export function lrAt(step, { baseLr = 1e-3, warmupSteps = 100, totalSteps = 10000, minLrFraction = 0.1 } = {}) {
  if (step < 0) step = 0;
  if (warmupSteps > 0 && step < warmupSteps) return baseLr * (step + 1) / warmupSteps;
  const t = Math.min(1, Math.max(0, (step - warmupSteps) / Math.max(1, totalSteps - warmupSteps)));
  const minLr = baseLr * minLrFraction;
  return minLr + 0.5 * (baseLr - minLr) * (1 + Math.cos(Math.PI * t));
}
