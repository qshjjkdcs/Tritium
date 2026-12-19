// Prioritized experience replay sampler (Training Acceleration Prompt §2.2).
//
// Priorities p_i are clipped to [minPriority, maxPriority] (capped weights),
// sampling probability is a mixture
//     q_i = (1 - uniformFraction) * p_i^alpha / sum(p^alpha) + uniformFraction / N
// (uniform replay fraction keeps exploration / corrects bias), and the returned
// importance-sampling weights are
//     w_i ∝ (N * q_i)^(-beta), normalised so the largest weight is 1.

export class PrioritizedReplay {
  constructor({ alpha = 0.6, beta = 0.4, uniformFraction = 0.1,
                minPriority = 1e-3, maxPriority = 100, rng = Math.random } = {}) {
    this.alpha = alpha;
    this.beta = beta;
    this.uniformFraction = Math.max(0, Math.min(1, uniformFraction));
    this.minPriority = minPriority;
    this.maxPriority = maxPriority;
    this.rng = rng;
    this.entries = [];
  }

  size() { return this.entries.length; }

  clip(priority) {
    const p = Number(priority);
    if (!Number.isFinite(p)) return this.minPriority;
    return Math.max(this.minPriority, Math.min(this.maxPriority, p));
  }

  add(item, priority = 1) {
    this.entries.push({ item, priority: this.clip(priority) });
    return this.entries.length - 1;
  }

  update(index, priority) {
    if (index < 0 || index >= this.entries.length) throw new Error('bad index');
    this.entries[index].priority = this.clip(priority);
  }

  // q_i for every entry
  probabilities() {
    const N = this.entries.length;
    if (N === 0) return [];
    let sum = 0;
    const pows = new Array(N);
    for (let i = 0; i < N; i++) { pows[i] = Math.pow(this.entries[i].priority, this.alpha); sum += pows[i]; }
    const u = this.uniformFraction;
    return pows.map(pw => (1 - u) * (pw / sum) + u / N);
  }

  sample(n) {
    const N = this.entries.length;
    if (N === 0) return { indices: [], weights: [], items: [] };
    const q = this.probabilities();
    const cdf = [];
    let c = 0;
    for (let i = 0; i < N; i++) { c += q[i]; cdf.push(c); }
    const indices = [];
    for (let k = 0; k < n; k++) {
      const r = this.rng() * c;
      let lo = 0, hi = N - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (cdf[mid] < r) lo = mid + 1; else hi = mid; }
      indices.push(lo);
    }
    const raw = indices.map(i => Math.pow(N * q[i], -this.beta));
    const maxW = Math.max(...raw);
    const weights = raw.map(w => w / maxW);
    return { indices, weights, items: indices.map(i => this.entries[i].item) };
  }
}
