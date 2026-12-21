// Small deterministic utilities shared by the Deuterium v2 pipeline (Node built-ins only).
import { createHash } from 'node:crypto';

export function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

// Deterministic 32-bit PRNG (mulberry32). Seed 0 is mapped to a non-zero state.
export function makeRng(seed) {
  let a = (Number(seed) >>> 0) || 0x9e3779b9;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Stable FNV-1a string hash (unsigned 32-bit).
export function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// Deterministic Fisher-Yates using a fresh PRNG.
export function deterministicShuffle(items, seed) {
  const rng = makeRng(seed);
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex');
}

export function round(x, digits = 6) {
  if (!Number.isFinite(x)) return null;
  const f = 10 ** digits;
  return Math.round(x * f) / f;
}

export function argmax(arr) {
  let best = 0;
  for (let i = 1; i < arr.length; i++) if (arr[i] > arr[best]) best = i;
  return best;
}

// Numerically stable softmax; returns a new array summing to ~1.
export function softmax(logits) {
  let m = -Infinity;
  for (const v of logits) if (v > m) m = v;
  const out = new Array(logits.length);
  let sum = 0;
  for (let i = 0; i < logits.length; i++) {
    const e = Math.exp(logits[i] - m);
    out[i] = e;
    sum += e;
  }
  for (let i = 0; i < out.length; i++) out[i] /= sum;
  return out;
}
