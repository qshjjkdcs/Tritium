#!/usr/bin/env node
// Tritium AutonomousDeveloper v0 (M10) Ã¢â‚¬â€ separate executable.
//
// Subcommands:
//   analyze                     repository/roadmap/test inventory (JSON)
//   verify [--cmd "<shell>"]Ã¢â‚¬Â¦   run validation commands, write a JSON report
//   bench                       run the engine bench and record nodes/nps
//   selfmod --file f --from a --to b --verify "<cmd>"
//                               bounded self-modification: whitelisted file only,
//                               exactly one occurrence, verification required,
//                               automatic revert on failure
//
// Reports are written under autodev/reports/ (git-ignored).
import { spawnSync, execSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = process.env.AUTODEV_ROOT ? path.resolve(process.env.AUTODEV_ROOT) : DEFAULT_ROOT;
const EXE = process.platform === 'win32' ? 'Tritium.exe' : 'Tritium';

// Bounded self-modification may only touch these files.
const SELFMOD_WHITELIST = ['src/search.cpp'];

function gitHead() {
  try { return execSync('git rev-parse --short HEAD', { cwd: ROOT, encoding: 'utf8' }).trim(); }
  catch { return null; }
}

function writeReport(kind, report) {
  const dir = path.join(ROOT, 'autodev', 'reports');
  mkdirSync(dir, { recursive: true });
  const name = new Date().toISOString().replace(/[:.]/g, '-') + '-' + kind + '.json';
  const file = path.join(dir, name);
  writeFileSync(file, JSON.stringify({ kind, ...report }, null, 2));
  return file;
}

function listReports() {
  const dir = path.join(ROOT, 'autodev', 'reports');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => {
    try {
      const r = JSON.parse(readFileSync(path.join(dir, f), 'utf8'));
      if (!r.kind) r.kind = (f.match(/-([a-z]+)\.json$/) || [])[1] || 'unknown';
      r.file = f;
      return r;
    } catch { return null; }
  }).filter(Boolean);
}

function history() {
  const rows = listReports().map(r => ({
    at: r.at || null, kind: r.kind, commit: r.commit || null,
    passed: r.passed !== undefined ? r.passed : (r.applied !== undefined ? r.applied : undefined),
    nodes: r.nodes !== undefined ? r.nodes : undefined,
  }));
  console.log(JSON.stringify(rows, null, 2));
}

function compare() {
  const benches = listReports().filter(r => r.kind === 'bench' && r.nodes !== undefined);
  if (benches.length < 2) { console.log('need at least two bench reports'); return; }
  const a = benches[benches.length - 2], b = benches[benches.length - 1];
  const delta = b.nodes - a.nodes;
  console.log(JSON.stringify({ previous: { at: a.at, commit: a.commit, nodes: a.nodes },
                                latest: { at: b.at, commit: b.commit, nodes: b.nodes },
                                delta, pct: a.nodes ? 100 * delta / a.nodes : null }, null, 2));
  if (delta !== 0) process.exitCode = 0; // informational: bench node counts may legitimately change
}

function benchOnce() {
  const r = spawnSync(path.join(ROOT, EXE), ['bench'], { cwd: ROOT, encoding: 'utf8', timeout: 600000 });
  if (r.status !== 0) throw new Error('bench failed ' + r.status);
  const m = [...(r.stdout || '').matchAll(/(\d+) nodes (\d+) nps/g)].pop();
  return m ? { nodes: Number(m[1]), nps: Number(m[2]) } : null;
}

function experiment(args) {
  const name = args[0];
  const exePath = path.join(ROOT, EXE);
  const node = `"${process.execPath}"`;
  const run = {
    'core-gate': () => runShell(`${node} tools/core_gate.mjs "${exePath}"`),
    'differential': () => runShell(`${node} tools/differential_perft.mjs --engine "${exePath}" --positions 16 --depth 2 --seed 1`),
    'timing': () => runShell(`${node} tools/timing_stress.mjs "${exePath}"`),
    'ponder': () => runShell(`${node} tools/ponder_gate.mjs "${exePath}"`),
    'fuzz': () => runShell(`${node} tools/fuzz_uci.mjs "${exePath}"`),
    'humanlike': () => runShell(`${node} tools/humanlike_gate.mjs "${exePath}"`),
    'modular': () => runShell(`${node} tools/modular_eval_gate.mjs "${exePath}"`),
    'shadow': () => runShell(`${node} tests/shadow.test.mjs`),
    'history': () => runShell(`${node} tools/history_gate.mjs "${exePath}"`),
    'engine-signal': () => runShell(`${node} --test tests/engine_signal.test.mjs`),
    'engine-gate': () => runShell(`${node} --test tests/engine_gate.test.mjs`),
    'bench-determinism': () => {
      const a = benchOnce(), b = benchOnce();
      const ok = !!a && !!b && a.nodes === b.nodes;
      return { cmd: 'bench x2', passed: ok, status: ok ? 0 : 1, ms: 0,
               tail: JSON.stringify({ first: a, second: b }) };
    },
  };
  if (!run[name]) { console.error('unknown experiment: ' + name + '\navailable: ' + Object.keys(run).join(', ')); process.exitCode = 1; return; }
  const t0 = Date.now();
  const check = run[name]();
  const report = { at: new Date().toISOString(), commit: gitHead(), experiment: name,
                   passed: check.passed, ms: Date.now() - t0, tail: check.tail };
  const file = writeReport('experiment', report);
  console.log(JSON.stringify(report));
  console.log('report:', file);
  if (!check.passed) process.exitCode = 1;
}

function cycle() {
  const steps = {};
  try {
    steps.analysis = analyze();
    steps.coreGate = runShell(`"${process.execPath}" tools/core_gate.mjs "${path.join(ROOT, EXE)}"`);
    const b = benchOnce();
    steps.bench = b;
    steps.passed = steps.coreGate.passed && !!b;
  } catch (e) {
    steps.error = String(e && e.message || e);
    steps.passed = false;
  }
  steps.at = new Date().toISOString();
  steps.commit = gitHead();
  const file = writeReport('cycle', steps);
  console.log(JSON.stringify({ at: steps.at, commit: steps.commit, passed: steps.passed,
                               bench: steps.bench || null, error: steps.error || null }));
  console.log('report:', file);
  if (!steps.passed) process.exitCode = 1;
}

function proposals() {
  const out = [];
  for (const dir of ['src', 'tests']) {
    const base = path.join(ROOT, dir);
    if (!existsSync(base)) continue;
    for (const f of readdirSync(base)) {
      if (!/\.(cpp|h|mjs)$/.test(f)) continue;
      const lines = readFileSync(path.join(base, f), 'utf8').split('\n');
      lines.forEach((l, i) => { if (/TODO|FIXME/.test(l)) out.push({ file: dir + '/' + f, line: i + 1, text: l.trim() }); });
    }
  }
  console.log(JSON.stringify({ todoMarkers: out, count: out.length }, null, 2));
}

function parseMilestones() {
  const rows = [];
  for (const line of readFileSync(path.join(ROOT, 'docs', 'IMPLEMENTATION_ROADMAP.md'), 'utf8').split('\n')) {
    if (!/^\| M\d+ \|/.test(line)) continue;
    const c = line.split('|').map(s => s.trim());
    const deps = (c[5] || '').split(',').map(s => s.trim()).filter(s => /^M\d+$/.test(s));
    let state = 'notStarted';
    if (c[3].includes('COMPLETE')) state = 'complete';
    else if (c[3].includes('IN DEVELOPMENT') || c[3].includes('FUNCTIONAL PROTOTYPE')) state = 'inProgress';
    rows.push({ id: c[1], name: c[2], state, deps, accept: c[4] || '' });
  }
  const byId = Object.fromEntries(rows.map(r => [r.id, r]));
  for (const r of rows) r.ready = r.state === 'notStarted' && r.deps.every(d => byId[d] && byId[d].state !== 'notStarted');
  return rows;
}

function milestones() {
  console.log(JSON.stringify(parseMilestones().map(r => ({
    id: r.id, name: r.name, state: r.state, deps: r.deps, ready: r.ready,
  })), null, 2));
}

function plan() {
  const rows = parseMilestones();
  const ready = rows.filter(r => r.ready);
  const active = rows.filter(r => r.state === 'inProgress');
  const out = ['# AutonomousDeveloper milestone plan', '',
    'Generated ' + new Date().toISOString() + ' from IMPLEMENTATION_ROADMAP.md', '',
    '## Actionable now Ã¢â‚¬â€ dependencies satisfied'];
  for (const r of ready) out.push(`- **${r.id}** ${r.name}`, `  - acceptance: ${r.accept}`);
  out.push('', '## In progress Ã¢â‚¬â€ improve / finish these');
  for (const r of active) out.push(`- **${r.id}** ${r.name} Ã¢â‚¬â€ ${r.accept}`);
  out.push('', '## Blocked (dependencies not started)');
  for (const r of rows.filter(r => r.state === 'notStarted' && !r.ready))
    out.push(`- ${r.id} Ã¢â‚¬â€ needs ${r.deps.join(', ') || 'none'}`);
  const dir = path.join(ROOT, 'autodev', 'plans');
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'plan-' + new Date().toISOString().replace(/[:.]/g, '-') + '.md');
  writeFileSync(file, out.join('\n') + '\n');
  console.log(JSON.stringify({ plan: file, ready: ready.map(r => r.id), inProgress: active.map(r => r.id) }));
}

function queuePath() { return path.join(ROOT, 'autodev', 'queue.json'); }
function loadQueue() {
  try { return JSON.parse(readFileSync(queuePath(), 'utf8')); } catch { return []; }
}
function saveQueue(q) {
  mkdirSync(path.dirname(queuePath()), { recursive: true });
  writeFileSync(queuePath(), JSON.stringify(q, null, 2));
}

function queue(args) {
  const [sub, ...rest] = args;
  if (!sub || sub === 'list') { console.log(JSON.stringify(loadQueue(), null, 2)); return; }
  if (sub === 'add') {
    const q = loadQueue();
    const t = { id: (q.length ? q[q.length - 1].id : 0) + 1, kind: rest[0], arg: rest[1] || null,
                added: new Date().toISOString() };
    q.push(t); saveQueue(q);
    console.log(JSON.stringify(t));
    return;
  }
  if (sub === 'run') {
    const q = loadQueue();
    for (const t of q) {
      if (t.kind === 'experiment') experiment([t.arg]);
      else if (t.kind === 'verify') verify([]);
      else if (t.kind === 'bench') bench();
      else { console.error('unknown queue kind: ' + t.kind); process.exitCode = 1; }
    }
    saveQueue([]);
    console.log('queue: ran ' + q.length + ' task(s)');
    return;
  }
  console.error('queue list | add <experiment|verify|bench> [arg] | run');
  process.exitCode = 1;
}

function backupDir() { return path.join(ROOT, 'autodev', 'backups'); }

function undo() {
  const dir = backupDir();
  if (!existsSync(dir)) { console.log('no backups'); return; }
  const files = readdirSync(dir).filter(f => f.endsWith('.json')).sort();
  if (!files.length) { console.log('no backups'); return; }
  const last = files[files.length - 1];
  const { file, original } = JSON.parse(readFileSync(path.join(dir, last), 'utf8'));
  writeFileSync(path.join(ROOT, file), original);
  rmSync(path.join(dir, last));
  console.log('restored ' + file + ' from ' + last);
}

function countLines(files) {
  let lines = 0;
  for (const f of files) lines += readFileSync(f, 'utf8').split('\n').length;
  return lines;
}

function analyze() {
  const roadmap = readFileSync(path.join(ROOT, 'docs', 'IMPLEMENTATION_ROADMAP.md'), 'utf8').split('\n');
  const milestones = { total: 0, byStatus: {}, rows: [] };
  for (const line of roadmap) {
    if (!/^\| M\d+ \|/.test(line)) continue;
    const c = line.split('|').map(s => s.trim());
    const status = c[3] || '';
    milestones.total++;
    milestones.rows.push({ id: c[1], status });
    let key = 'other';
    if (status.startsWith('NOT STARTED')) key = 'notStarted';
    else if (status.includes('COMPLETE')) key = 'complete';
    else if (status.includes('IN DEVELOPMENT')) key = 'inDevelopment';
    else if (status.includes('FUNCTIONAL PROTOTYPE')) key = 'prototype';
    milestones.byStatus[key] = (milestones.byStatus[key] || 0) + 1;
  }

  const src = readdirSync(path.join(ROOT, 'src')).filter(f => /\.(cpp|h)$/.test(f));
  const srcLines = countLines(src.map(f => path.join(ROOT, 'src', f)));
  const testsDir = path.join(ROOT, 'tests');
  const tests = readdirSync(testsDir);
  const cppSuites = tests.filter(f => f.endsWith('.cpp')).length;
  const nodeTests = tests.filter(f => f.endsWith('.test.mjs')).length;

  let todo = 0;
  for (const f of src) {
    const t = readFileSync(path.join(ROOT, 'src', f), 'utf8');
    todo += (t.match(/TODO|FIXME/g) || []).length;
  }

  return {
    at: new Date().toISOString(),
    commit: gitHead(),
    milestones,
    source: { files: src.length, lines: srcLines },
    tests: { cppSuites, nodeTests },
    todoMarkers: todo,
  };
}

function argAfter(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

function runShell(cmd) {
  const t0 = Date.now();
  const r = spawnSync(cmd, { cwd: ROOT, shell: true, encoding: 'utf8', timeout: 600000 });
  return { cmd, status: r.status, passed: r.status === 0, ms: Date.now() - t0,
           tail: ((r.stdout || '') + (r.stderr || '')).slice(-800) };
}

function verify(args) {
  const cmds = [];
  for (let i = 0; i < args.length; i++) if (args[i] === '--cmd') cmds.push(args[++i]);
  if (!cmds.length) {
    if (!existsSync(path.join(ROOT, EXE))) {
      console.error('no engine built and no --cmd given'); process.exitCode = 1; return;
    }
    cmds.push(`"${process.execPath}" tools/core_gate.mjs ${EXE}`);
  }
  const report = { at: new Date().toISOString(), commit: gitHead(), checks: [] };
  for (const c of cmds) report.checks.push(runShell(c));
  report.passed = report.checks.every(c => c.passed);
  const file = writeReport('verify', report);
  console.log(JSON.stringify(report, null, 2));
  console.log('report:', file);
  if (!report.passed) process.exitCode = 1;
}

function bench() {
  const r = spawnSync(path.join(ROOT, EXE), ['bench'], { cwd: ROOT, encoding: 'utf8', timeout: 600000 });
  if (r.status !== 0) { console.error('bench failed', r.status); process.exitCode = 1; return; }
  const m = [...(r.stdout || '').matchAll(/(\d+) nodes (\d+) nps/g)].pop();
  const report = { at: new Date().toISOString(), commit: gitHead(),
                   nodes: m ? Number(m[1]) : null, nps: m ? Number(m[2]) : null };
  const file = writeReport('bench', report);
  console.log(JSON.stringify(report));
  console.log('report:', file);
}

function selfmod(args) {
  const file = argAfter(args, '--file');
  const from = argAfter(args, '--from');
  const to = argAfter(args, '--to');
  const verifyCmd = argAfter(args, '--verify');
  if (!file || from === undefined || to === undefined || !verifyCmd) {
    console.error('selfmod requires --file --from --to --verify');
    process.exitCode = 1; return;
  }
  if (!SELFMOD_WHITELIST.includes(file)) {
    console.error('selfmod: file not whitelisted: ' + file);
    process.exitCode = 1; return;
  }
  const full = path.join(ROOT, file);
  const original = readFileSync(full, 'utf8');
  const occurrences = original.split(from).length - 1;
  if (occurrences !== 1) {
    console.error(`selfmod: expected exactly one occurrence, got ${occurrences}`);
    process.exitCode = 1; return;
  }
  if (args.includes('--dry-run')) {
    console.log(JSON.stringify({ dryRun: true, file, from, to, verify: verifyCmd }));
    return;
  }
  mkdirSync(backupDir(), { recursive: true });
  writeFileSync(path.join(backupDir(), new Date().toISOString().replace(/[:.]/g, '-') + '.json'),
                JSON.stringify({ file, original }));
  writeFileSync(full, original.replace(from, to));
  const check = runShell(verifyCmd);
  const report = { at: new Date().toISOString(), commit: gitHead(), file, from, to,
                   verify: verifyCmd, verifyStatus: check.status, applied: check.passed };
  if (!check.passed) {
    writeFileSync(full, original); // automatic revert
    report.reverted = true;
  }
  const fileOut = writeReport('selfmod', report);
  console.log(JSON.stringify(report));
  console.log('report:', fileOut);
  if (!check.passed) process.exitCode = 1;
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'analyze') console.log(JSON.stringify(analyze(), null, 2));
else if (cmd === 'verify') verify(rest);
else if (cmd === 'bench') bench();
else if (cmd === 'selfmod') selfmod(rest);
else if (cmd === 'experiment') experiment(rest);
else if (cmd === 'cycle') cycle();
else if (cmd === 'history') history();
else if (cmd === 'compare') compare();
else if (cmd === 'proposals') proposals();
else if (cmd === 'milestones') milestones();
else if (cmd === 'plan') plan();
else if (cmd === 'queue') queue(rest);
else if (cmd === 'undo') undo();
else {
  console.log('Tritium AutonomousDeveloper (M10 v0)');
  console.log('  analyze | verify [--cmd CMD]... | bench');
  console.log('  selfmod --file F --from A --to B --verify CMD [--dry-run]');
  console.log('  experiment <core-gate|differential|timing|ponder|fuzz|humanlike|modular|shadow|history|engine-signal|engine-gate|bench-determinism>');
  console.log('  cycle | history | compare | proposals | milestones | plan | queue ... | undo');
  process.exitCode = cmd ? 1 : 0;
}
