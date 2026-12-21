// Fusion meta-training pipeline (outer loop over training runs).
// Owns a small deterministic multi-armed-bandit over training configurations
// (epochs / learning-rate arms), records every cycle outcome and chooses the next
// configuration. State is versioned in <cycle-dir>/hparam-search.json.
// Usage (CLI): node fusion_meta_trainer.mjs --cycle-dir fusion-runs/gpu-cycle [--show]
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const STATE_SCHEMA = 'fusion-hparam-search-v1';

function atomicWrite(path, obj) {
  const tmp = path + '.' + process.pid + '.tmp';
  writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n');
  renameSync(tmp, path);
}

function readJson(path, fallback) {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return fallback; }
}

export function hpStatePath(cycleDir) { return join(cycleDir, 'hparam-search.json'); }

export function initHpState(defaults) {
  const epochs = Math.max(1, Math.trunc(defaults.epochs ?? 12));
  const lr = Number(defaults.lr ?? 0.001);
  // Arms: the baseline plus lower LR / longer epochs / both. Small, bounded space.
  const arms = [
    { name: 'baseline', epochs, lr },
    { name: 'longer', epochs: Math.min(2000, epochs * 2), lr },
    { name: 'lower-lr', epochs, lr: lr / 2 },
    { name: 'longer-lower-lr', epochs: Math.min(2000, epochs * 2), lr: lr / 2 },
  ];
  return { schema: STATE_SCHEMA, createdAt: new Date().toISOString(), arms, trials: [], current: null, nextTrialId: 1,
    ucbC: 1.4, reward: 'validation accepted=1; otherwise validation score (fallback 0)' };
}

export function loadHpState(cycleDir, defaults) {
  const st = readJson(hpStatePath(cycleDir), null);
  if (!st || st.schema !== STATE_SCHEMA || !Array.isArray(st.arms) || !st.arms.length) return initHpState(defaults);
  return st;
}

export function hpChoose(cycleDir, defaults) {
  mkdirSync(cycleDir, { recursive: true });
  let st = loadHpState(cycleDir, defaults);
  // If the worker default baseline changed (e.g. default epochs 12 -> 300),
  // start a fresh HPO state so old arms do not silently override the new default.
  if (!st.arms.length || st.arms[0].epochs !== defaults.epochs || st.arms[0].lr !== defaults.lr) st = initHpState(defaults);
  const counts = st.arms.map(() => 0), sums = st.arms.map(() => 0);
  for (const t of st.trials) {
    if (typeof t.arm !== 'number' || t.arm < 0 || t.arm >= st.arms.length) continue;
    if (t.reward === undefined || t.reward === null) continue;
    counts[t.arm]++; sums[t.arm] += Number(t.reward) || 0;
  }
  const n = st.trials.filter(t => t.reward !== undefined && t.reward !== null).length;
  let best = -1, bestScore = -Infinity;
  for (let i = 0; i < st.arms.length; ++i) {
    const mean = counts[i] ? sums[i] / counts[i] : 0;
    const ucb = counts[i] ? st.ucbC * Math.sqrt(Math.log(n + 1) / counts[i]) : 1e9; // unexplored first
    const score = mean + ucb;
    if (score > bestScore) { bestScore = score; best = i; }
  }
  const arm = st.arms[best];
  const trial = { id: st.nextTrialId++, arm: best, armName: arm.name, config: { epochs: arm.epochs, lr: arm.lr },
    startedAt: new Date().toISOString(), reward: null, result: null };
  st.current = trial; st.trials.push(trial);
  atomicWrite(hpStatePath(cycleDir), st);
  return { ...trial.config, trialId: trial.id, arm: best, armName: arm.name };
}

export function hpRecord(cycleDir, result) {
  const st = loadHpState(cycleDir, { epochs: 12, lr: 0.001 });
  // After JSON load st.current and its copy in st.trials are different objects;
  // update the trial record in the array (the one that gets persisted).
  const ct = st.current;
  const t = (ct && st.trials.find(x => x.id === ct.id)) || st.trials[st.trials.length - 1];
  if (!t) return null;
  const accepted = !!(result.accepted || result.decision === 'promoted');
  let reward = 0;
  if (accepted) reward = 1;
  else if (typeof result.score === 'number' && Number.isFinite(result.score)) reward = Math.max(0, Math.min(1, result.score));
  t.result = { at: new Date().toISOString(), decision: result.decision ?? null, accepted,
    score: typeof result.score === 'number' ? result.score : null, elo: result.elo ?? null,
    trainLoss: result.trainLoss ?? null, valLoss: result.valLoss ?? null, durationSec: result.durationSec ?? null };
  t.reward = reward;
  st.current = null;
  atomicWrite(hpStatePath(cycleDir), st);
  return { trialId: t.id, arm: t.arm, armName: t.armName, reward };
}

export function hpSummary(cycleDir, defaults) {
  const st = loadHpState(cycleDir, defaults);
  const by = st.arms.map((a, i) => { const ts = st.trials.filter(t => t.arm === i && t.reward !== null);
    return { name: a.name, config: { epochs: a.epochs, lr: a.lr }, trials: ts.length,
      meanReward: ts.length ? ts.reduce((s, t) => s + (Number(t.reward) || 0), 0) / ts.length : null,
      bestReward: ts.length ? Math.max(...ts.map(t => Number(t.reward) || 0)) : null }; });
  return { schema: STATE_SCHEMA, nextTrialId: st.nextTrialId, totalTrials: st.trials.length, arms: by,
    recent: st.trials.slice(-10).map(t => ({ id: t.id, armName: t.armName, startedAt: t.startedAt, reward: t.reward, result: t.result })) };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : d; };
  const cycleDir = resolve(arg('cycle-dir', 'fusion-runs/gpu-cycle'));
  console.log(JSON.stringify(hpSummary(cycleDir, { epochs: 12, lr: 0.001 }), null, 2));
}
