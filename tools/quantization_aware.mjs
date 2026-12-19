// Quantisation-aware training v1 (advanced technique, behind the
// quantizationAwareTraining flag, default off): symmetric fake-quantisation
// helpers for simulating low-bit weights during training.

export function symmetricScale(values, bits = 8) {
  if (bits < 2) throw new Error('bits must be >= 2');
  let m = 0;
  for (const v of values) m = Math.max(m, Math.abs(v));
  const qmax = 2 ** (bits - 1) - 1;
  return m === 0 ? 1 : m / qmax;
}

export function fakeQuantize(values, bits = 8) {
  const qmax = 2 ** (bits - 1) - 1;
  const scale = symmetricScale(values, bits);
  return values.map(v => Math.max(-qmax, Math.min(qmax, Math.round(v / scale))) * scale);
}

export function quantizationError(values, bits = 8) {
  if (!values.length) return 0;
  const q = fakeQuantize(values, bits);
  let s = 0;
  for (let i = 0; i < values.length; i++) { const d = q[i] - values[i]; s += d * d; }
  return s / values.length;
}
