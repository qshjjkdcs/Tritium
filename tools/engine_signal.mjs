// Offline M16. One predeclared context and one independent opportunity
// per opening family. Scores are nonnegative mover losses in displayed cp.
import { Chess } from 'chess.js';
import { EngineProfileStore } from './engine_adapt.mjs';

function requireData(ok, why) {
  if (!ok) throw new Error(why);
}
const label = x => typeof x === 'string' && x.trim().length > 0;
const digest = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
const count = x => Number.isSafeInteger(x) && x > 0;

export function identity(engine) {
  const { engineId, version, config: c } = engine;
  requireData(label(version) && digest(c?.binary) && digest(c.network)
    && count(c.threads) && count(c.hashMB) && label(c.clock) && label(c.tablebases)
    && c.options && Object.getPrototypeOf(c.options) === Object.prototype, 'unpinned identity');
  return EngineProfileStore.key(engineId, version, c);
}

// Earlier versions can suggest a prior only under matching playing conditions.
// Network and binary may differ across releases. Never pool their observations.
function conditions({ config: { binary, network, ...rest } }) {
  return EngineProfileStore.key('conditions', '', rest);
}

function score(p, rows) {
  let brier = 0, logLoss = 0;
  for (const y of rows) {
    brier += (p - y) ** 2;
    logLoss -= y ? Math.log(p) : Math.log1p(-p);
  }
  return { p, brier: brier / rows.length, logLoss: logLoss / rows.length };
}

export function studySignal({ target, source, context, verifier, prior, cutoff, asOf,
                              maxAge, observations }) {
  const targetKey = identity(target);
  const sourceKey = source ? identity(source) : null;
  requireData(label(context) && digest(verifier) && Number.isFinite(prior)
    && prior > 0 && prior < 1 && count(cutoff) && count(asOf) && count(maxAge)
    && cutoff < asOf && Array.isArray(observations), 'invalid study');
  if (source) requireData(source.engineId === target.engineId && source.version !== target.version
    && conditions(source) === conditions(target), 'incompatible source');

  const games = new Set(), families = new Set();
  const train = [], history = [], test = [];
  let stale = 0, disputed = 0;
  for (const row of observations) {
    const key = identity(row.engine);
    const historical = key === sourceKey;
    requireData((historical || key === targetKey) && row.context === context
      && row.verifier === verifier && label(row.game) && label(row.family)
      && count(row.at) && row.at <= asOf && (!historical || row.at < cutoff),
      'invalid provenance or split');
    requireData(!games.has(row.game) && !families.has(row.family), 'repeated game or family');
    games.add(row.game);
    families.add(row.family);
    if (asOf - row.at > maxAge) { stale++; continue; }
    const board = new Chess(row.fen);
    const legal = board.moves({ verbose: true });
    requireData(label(row.fen) && board.fen() === row.fen && !board.isGameOver()
      && legal.length > 1 && legal.some(m => m.lan === row.move), 'invalid opportunity');
    const losses = [row.evalLossCp, row.recheckCp];
    requireData(losses.every(x => Number.isSafeInteger(x) && x >= 0), 'invalid loss');
    const micro = x => x >= 10 && x <= 50;
    if (micro(losses[0]) !== micro(losses[1])) disputed++;
    // Include sound replies, disagreements and larger losses in the denominator.
    const bucket = historical ? history : row.at < cutoff ? train : test;
    bucket.push(Number(losses.every(micro)));
  }

  const hits = rows => rows.reduce((a, b) => a + b, 0);
  const report = { targetKey, sourceKey, context, verifier, cutoff, asOf, maxAge, prior,
    stale, disputed, train: train.length, hits: hits(train), source: history.length,
    sourceHits: hits(history), heldOut: test.length, heldOutHits: hits(test),
    status: 'sparse', investigate: false, live: false };
  if (!test.length) return report;
  // Eight prior opportunities. Historical data can replace at most two.
  const local = (hits(train) + 8 * prior) / (train.length + 8);
  const old = (hits(history) + 8 * prior) / (history.length + 8);
  const mixed = local + 2 * (old - prior) / (train.length + 8);
  // Fixed-sample interval on target-only replication, never on borrowed data.
  const rate = hits(test) / test.length;
  const radius = Math.sqrt(Math.log(40) / (2 * test.length));
  report.interval = [Math.max(0, rate - radius), Math.min(1, rate + radius)];
  report.general = score(prior, test);
  report.local = score(local, test);
  report.transfer = history.length ? score(mixed, test) : null;
  if (train.length < 20 || test.length < 20) return report;
  const beats = (a, b) => a.brier < b.brier && a.logLoss < b.logLoss;
  const transferable = report.transfer && beats(report.transfer, report.general)
    && beats(report.transfer, report.local);
  report.status = transferable ? 'transfer-hypothesis'
    : beats(report.local, report.general) ? 'local-hypothesis' : 'general';
  const candidate = transferable ? mixed : local;
  report.investigate = report.status !== 'general' && candidate > prior
    && report.interval[0] > prior;
  return report;
}
