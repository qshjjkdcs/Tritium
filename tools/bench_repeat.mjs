#!/usr/bin/env node
// Run the engine bench several times and report median/min/max NPS.
// Usage: node tools/bench_repeat.mjs [--engine ./Tritium.exe] [--runs 5] [--json]
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function parseBenchOutput(output) {
  const line = output.split(/\r?\n/).map(x => x.trim()).filter(Boolean).reverse()
    .find(x => /^\d+ nodes \d+ nps$/.test(x));
  if (!line) throw new Error('bench output has no "<nodes> nodes <nps> nps" line');
  const [, nodes, nps] = /^(\d+) nodes (\d+) nps$/.exec(line);
  return { line, nodes: Number(nodes), nps: Number(nps) };
}

const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

export function summarizeBenchRuns(samples) {
  if (!samples.length) throw new Error('no bench samples');
  const nodeCounts = [...new Set(samples.map(x => x.nodes))];
  return {
    runs: samples.length,
    nodes: nodeCounts.length === 1 ? nodeCounts[0] : null,
    nodesConsistent: nodeCounts.length === 1,
    nps: samples.map(x => x.nps),
    npsMedian: median(samples.map(x => x.nps)),
    npsMin: Math.min(...samples.map(x => x.nps)),
    npsMax: Math.max(...samples.map(x => x.nps)),
  };
}

function parseArgs(argv) {
  const a = { engine: './Tritium.exe', runs: 5, json: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--json') { a.json = true; continue; }
    if (key === '--help') { a.help = true; continue; }
    if (!key.startsWith('--') || i + 1 >= argv.length) throw new Error('expected --option value: ' + key);
    const value = argv[++i];
    if (key === '--engine') a.engine = value;
    else if (key === '--runs') a.runs = Number(value);
    else throw new Error('unknown option ' + key);
  }
  if (!Number.isSafeInteger(a.runs) || a.runs < 1) throw new Error('--runs must be a positive integer');
  return a;
}

function main() {
  const a = parseArgs(process.argv.slice(2));
  if (a.help) {
    console.log('usage: node tools/bench_repeat.mjs [--engine path] [--runs n] [--json]');
    return;
  }
  const exe = resolve(a.engine);
  const samples = [];
  for (let i = 0; i < a.runs; i++) {
    const start = process.hrtime.bigint();
    const r = spawnSync(exe, ['bench'], { encoding: 'utf8', timeout: 120000, maxBuffer: 32 * 1024 * 1024 });
    const wallMs = Number((process.hrtime.bigint() - start) / 1000000n);
    if (r.error) throw r.error;
    if (r.status !== 0) throw new Error('bench exited with ' + r.status + ': ' + (r.stderr || '').slice(-400));
    samples.push({ ...parseBenchOutput((r.stdout || '') + '\n' + (r.stderr || '')), wallMs });
  }
  const summary = { engine: exe, ...summarizeBenchRuns(samples), samples,
    host: { platform: process.platform, arch: process.arch, cpu: os.cpus()[0]?.model ?? null,
      cpus: os.cpus().length } };
  if (a.json) console.log(JSON.stringify(summary, null, 2));
  else console.log(`bench_repeat: ${summary.nodes ?? 'varying'} nodes; median ${summary.npsMedian} nps `
    + `(min ${summary.npsMin}, max ${summary.npsMax}); ${summary.runs} run(s)`);
  if (!summary.nodesConsistent) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
