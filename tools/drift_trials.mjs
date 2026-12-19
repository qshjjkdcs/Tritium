// Synthetic stress test. One opening decision per game and one fresh process
// per stream. Each arm sees the same draws. No private profiles or networks.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const exe = process.platform === 'win32' ? './holdout.exe' : './holdout';
const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length;
const legal = ['a2a3','a2a4','b1a3','b1c3','b2b3','b2b4','c2c3','c2c4','d2d3','d2d4',
               'e2e3','e2e4','f2f3','f2f4','g1f3','g1h3','g2g3','g2g4','h2h3','h2h4'];

function trial(scenario, seed) {
  function random() {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  }
  const rows = [];
  for (let i = 0; i < 200; ++i) {
    const shifted = scenario === 'shift' && i >= 140;
    const u = random();
    let move = u < 0.8 ? 'e2e4' : u < 0.95 ? 'd2d4' : 'c2c4';
    if (shifted) move = u < 0.8 ? 'g1f3' : u < 0.95 ? 'c2c4' : 'e2e4';
    if (scenario === 'reweight' && i >= 140)
      move = u < 0.35 ? 'e2e4' : u < 0.95 ? 'd2d4' : 'c2c4';
    if (scenario === 'uniform') move = legal[Math.floor(u * legal.length)];
    rows.push([i < 80 ? 'train' : 'test', i, 'w', move].join(' '));
  }
  const run = path => JSON.parse(execFileSync(path, ['--online'], {
    input: rows.join('\n'), encoding: 'utf8', timeout: 10000,
  }));
  const result = run(exe);
  if (process.argv[2]) {
    const prior = run(process.argv[2]);
    for (const arm of ['uniform', 'adaptive', 'expanding', 'mixture'])
      assert.deepEqual(result[arm] ?? result.online[arm], prior[arm] ?? prior.online[arm]);
  }
  return result;
}

// One alarm per stream. An early alarm consumes the opportunity to detect
// a switch. Report it separately from streams with no alarm.
function detection(runs, shift, arm) {
  const alarms = runs.map(r => r.online[arm].firstDecision).filter(t => t !== null);
  const falseAlarms = alarms.filter(t => !shift || t <= 60).length;
  const delays = shift ? alarms.filter(t => t > 60).map(t => t - 60).sort((a,b) => a-b) : [];
  const q = p => delays.length ? delays[Math.ceil(p * delays.length) - 1] : null;
  return { streams: runs.length, falseAlarms, detected: delays.length,
    missed: shift ? runs.length - delays.length : null,
    medianDelay: q(0.5), p95Delay: q(0.95),
    meanMonitorUs: mean(runs.map(r => r.online.driftUs.mean)) };
}

for (const offset of [0, 1000]) for (const scenario of ['stable', 'shift', 'reweight', 'uniform']) {
  const runs = Array.from({length: 32}, (_, i) => trial(scenario, Math.imul(offset + i + 1, 0x9e3779b9)));
  const shift = scenario === 'shift' || scenario === 'reweight';
  const drift = detection(runs, shift, 'drift');
  const guarded = detection(runs, shift, 'guardedDrift');
  const summary = {};
  for (const arm of ['uniform', 'adaptive', 'expanding', 'mixture']) {
    summary[arm] = {};
    for (const key of ['top1', 'logLoss', 'brier', 'ece'])
      summary[arm][key] = mean(runs.map(r => (r[arm] ?? r.online[arm])[key]));
  }
  const paired = runs.map(r => r.online.mixture.logLoss - r.online.expanding.logLoss);
  const delta = mean(paired);
  const se = Math.sqrt(mean(paired.map(x => (x-delta)**2)) / (paired.length-1));
  console.log(JSON.stringify({offset, scenario, drift, guarded, ...summary, delta, approximate95: [delta-2.04*se, delta+2.04*se]}));
}
