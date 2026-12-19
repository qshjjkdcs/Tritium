// M20 — advanced meta-learning foundation: UCB1 bandit over experiment arms
// (which technique/strategy to try next), averaged rewards in [0, 1].

export class UcbBandit {
  constructor(names) {
    this.arms = new Map(names.map(n => [n, { n: 0, mean: 0 }]));
    this.total = 0;
  }
  select() {
    for (const [name, a] of this.arms)
      if (a.n === 0) return name; // try every arm once first
    let best = null, bestScore = -Infinity;
    for (const [name, a] of this.arms) {
      const score = a.mean + Math.sqrt(2 * Math.log(this.total) / a.n);
      if (score > bestScore) { bestScore = score; best = name; }
    }
    return best;
  }
  update(name, reward) {
    const a = this.arms.get(name);
    if (!a) throw new Error('unknown arm: ' + name);
    a.n++;
    a.mean += (reward - a.mean) / a.n;
    this.total++;
  }
  summary() { return [...this.arms].map(([name, a]) => ({ name, ...a })); }
}
