// M16 — Engine Opponent Adaptation System (local prototype).
//
// Engine-specific profiles: identity (name + version + config), observed
// micro-error positions and an adaptation summary. Profiles are keyed by
// engine identity so different versions stay separate (cross-version data
// must be recorded, not silently merged).

export class EngineProfileStore {
  constructor() { this.profiles = new Map(); }
  static key(engineId, version, config = '') { return `${engineId}|${version}|${config}`; }
  record(record) {
    const k = EngineProfileStore.key(record.engineId, record.engineVersion || '', record.config || '');
    let p = this.profiles.get(k);
    if (!p) {
      p = { engineId: record.engineId, version: record.engineVersion || '', config: record.config || '',
            games: 0, errors: [] };
      this.profiles.set(k, p);
    }
    p.errors.push(record);
    return k;
  }
  get(engineId, version = '', config = '') {
    return this.profiles.get(EngineProfileStore.key(engineId, version, config)) || null;
  }
  list() { return [...this.profiles.values()]; }
}

// Aggregate a profile into adaptation signals: how often it errs and in
// which positions (fen → mean loss). Purely descriptive.
export function adaptationSummary(profile) {
  if (!profile) return null;
  const byFen = {};
  for (const e of profile.errors) {
    const f = byFen[e.fen] || (byFen[e.fen] = { count: 0, totalLoss: 0 });
    f.count++;
    f.totalLoss += e.evalLossCp || 0;
  }
  const hot = Object.entries(byFen)
    .map(([fen, v]) => ({ fen, count: v.count, avgLossCp: v.totalLoss / v.count }))
    .sort((a, b) => b.count - a.count || b.avgLossCp - a.avgLossCp);
  return { engineId: profile.engineId, version: profile.version,
           errorCount: profile.errors.length, hotPositions: hot.slice(0, 10) };
}
