// Population-based training helper (Training Acceleration Prompt §3, advanced
// item; feature flag `populationBasedTraining`, off by default).
//
// A tiny budget-limited population of hyperparameter configs. After each
// generation the worst `fraction` copy the hyperparameters of a random top
// performer and perturb them (log-normal); the best member is never perturbed.

export class PopulationBasedTraining {
  constructor(population, { fraction = 0.25, perturb = 0.2, rng = Math.random } = {}) {
    if (!Array.isArray(population) || population.length === 0) throw new Error('population required');
    this.pop = population.map(p => ({ ...p }));
    this.fraction = fraction;
    this.perturb = perturb;
    this.rng = rng;
  }

  static perturbValue(v, amount, rng) {
    const x = Number(v);
    if (!Number.isFinite(x) || x <= 0) return v;
    const factor = Math.exp((rng() * 2 - 1) * amount);
    return x * factor;
  }

  // scores: number[] aligned with this.pop. Returns the new population.
  step(scores) {
    const n = this.pop.length;
    const order = scores.map((s, i) => ({ s, i })).sort((a, b) => b.s - a.s || a.i - b.i);
    const keep = Math.max(1, Math.round(n * this.fraction));
    const top = order.slice(0, Math.max(1, Math.ceil(n / 2)));
    for (let k = 0; k < keep; k++) {
      const worst = order[n - 1 - k].i;
      const parent = top[Math.floor(this.rng() * top.length)].i;
      const copy = { ...this.pop[parent] };
      for (const key of Object.keys(copy)) copy[key] = PopulationBasedTraining.perturbValue(copy[key], this.perturb, this.rng);
      this.pop[worst] = copy;
    }
    return this.pop;
  }
}
