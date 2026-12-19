#!/usr/bin/env node
// Tritium AutonomousDeveloper v0 (M10) — separate executable.
//
// Subcommands:
//   analyze                     repository/roadmap/test inventory (JSON)
//   verify [--cmd "<shell>"]…   run validation commands, write a JSON report
//   bench                       run the engine bench and record nodes/nps
//   selfmod --file f --from a --to b --verify "<cmd>"
//                               bounded self-modification: whitelisted file only,
//                               exactly one occurrence, verification required,
//                               automatic revert on failure
//
// Reports are written under autodev/reports/ (git-ignored).
import { spawnSync, execSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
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
  writeFileSync(file, JSON.stringify(report, null, 2));
  return file;
}

function countLines(files) {
  let lines = 0;
  for (const f of files) lines += readFileSync(f, 'utf8').split('\n').length;
  return lines;
}

function analyze() {
  const roadmap = readFileSync(path.join(ROOT, 'IMPLEMENTATION_ROADMAP.md'), 'utf8').split('\n');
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
else {
  console.log('Tritium AutonomousDeveloper (M10 v0)');
  console.log('  analyze | verify [--cmd CMD]... | bench | selfmod --file F --from A --to B --verify CMD');
  process.exitCode = cmd ? 1 : 0;
}
