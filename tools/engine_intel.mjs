// M15 — opposing-engine detection & error intelligence (local prototype).
//
//  - BayesianDetector: accumulate log-likelihood ratios to a posterior
//    probability (e.g. "opponent is an engine"); never claims more than the
//    evidence supports.
//  - error records carry provenance; micro-error mining selects small but
//    repeated losses (inaccuracy patterns in strong engines).

export class BayesianDetector {
  constructor(prior = 0.5) { this.reset(prior); }
  reset(prior = 0.5) {
    this.prior = prior;
    this.logOdds = Math.log(prior / (1 - prior));
  }
  observeLikelihoodRatio(lr) {
    if (!(lr > 0)) throw new Error('likelihood ratio must be > 0');
    this.logOdds += Math.log(lr);
    return this.posterior();
  }
  posterior() { return 1 / (1 + Math.exp(-this.logOdds)); }
}

export function errorRecord({ engineId, engineVersion = '', fen, move, evalLossCp, source = '', config = '', at = new Date().toISOString() }) {
  if (!engineId || !fen) throw new Error('engineId and fen required');
  return { engineId, engineVersion, fen, move, evalLossCp, source, config, at };
}

// "micro errors": losses in [minCp, maxCp] — the small inaccuracies strong
// engines still make. Sorted by loss ascending (subtle first).
export function mineMicroErrors(records, { minCp = 10, maxCp = 50 } = {}) {
  return records
    .filter(r => r.evalLossCp >= minCp && r.evalLossCp <= maxCp)
    .sort((a, b) => a.evalLossCp - b.evalLossCp);
}

export function summarizeErrors(records) {
  const byEngine = {};
  for (const r of records) {
    const e = byEngine[r.engineId] || (byEngine[r.engineId] = { count: 0, totalLoss: 0 });
    e.count++;
    e.totalLoss += r.evalLossCp || 0;
  }
  return byEngine;
}
