#!/usr/bin/env node
// Index and query saved search SPRT and SPSA experiment records.
// Usage:
//   node tools/search_experiments.mjs scan --dir path [--json]
//   node tools/search_experiments.mjs scan --dir path --kind sprt --decision continue
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const SPRT_SCHEMA = 'tritium-search-sprt-v1';
const SPSA_SCHEMA = 'tritium-spsa-v1';

function compactSides(config) {
  return {
    baseline: config?.baseline?.sha256 ?? null,
    candidate: config?.candidate?.sha256 ?? null,
    optionsA: config?.optionsA ?? {}, optionsB: config?.optionsB ?? {},
    movetime: config?.movetime ?? null, maxPlies: config?.maxPlies ?? null,
    clock: config?.clock ?? null,
    seed: config?.seed ?? null,
    openings: config?.openings ? { count: config.openings.count, sha256: config.openings.sha256 } : null,
    sprt: config?.sprt ?? null,
  };
}

export function summarizeRecord(record, file = null) {
  if (!record || typeof record !== 'object') return null;
  if (record.schema === SPRT_SCHEMA) {
    const summary = record.summary || {};
    return {
      kind: 'sprt', file, schema: record.schema,
      createdAt: record.createdAt ?? null, updatedAt: record.updatedAt ?? null,
      pin: record.pin ?? null,
      ...compactSides(record.config),
      pairs: summary.pairs ?? record.pairs?.length ?? 0,
      counts: summary.counts ?? null, score: summary.score ?? null,
      elo: summary.elo ?? null, llr: summary.llr ?? null,
      decision: summary.decision ?? 'continue',
      elo95: summary.bootstrap?.elo95 ?? null,
    };
  }
  if (record.schema === SPSA_SCHEMA) {
    const history = Array.isArray(record.history) ? record.history : [];
    const config = record.config || {};
    const last = history.length ? history[history.length - 1] : null;
    return {
      kind: 'spsa', file, schema: record.schema,
      createdAt: record.createdAt ?? null, updatedAt: record.updatedAt ?? null,
      signature: record.signature ?? null,
      exe: config.exe?.sha256 ?? null, names: config.names ?? [],
      pairsPerArm: config.pairs ?? null, movetime: config.movetime ?? null,
      seed: config.seed ?? null,
      iterations: history.length,
      params: (record.params || []).map(p => ({ name: p.name, value: p.value })),
      lastScores: last ? { plus: last.plus?.score ?? null, minus: last.minus?.score ?? null } : null,
    };
  }
  return null;
}

export function collectExperiments(directory) {
  const records = [];
  function walk(dir) {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) { walk(path); continue; }
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      try {
        const summary = summarizeRecord(JSON.parse(readFileSync(path, 'utf8')), path);
        if (summary) records.push(summary);
      } catch { /* ignore unrelated or partially written JSON */ }
    }
  }
  walk(resolve(directory));
  records.sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
  return records;
}

export function filterExperiments(records, { kind, decision } = {}) {
  return records.filter(record =>
    (!kind || record.kind === kind) && (!decision || record.decision === decision));
}

export function formatExperimentRow(record) {
  const common = `${record.kind.padEnd(4)} ${String(record.createdAt || '').slice(0, 19)} `;
  if (record.kind === 'sprt') {
    return common + `${record.decision.padEnd(10)} pairs=${record.pairs} score=${record.score ?? 'n/a'} `
      + `elo=${record.elo === null ? 'n/a' : Number(record.elo).toFixed(1)} llr=${record.llr === null ? 'n/a' : Number(record.llr).toFixed(3)}`;
  }
  return common + `iterations=${record.iterations} ` + record.params.map(p => `${p.name}=${p.value}`).join(' ');
}

function parseArgs(argv) {
  const a = { command: argv[0] || 'scan', dir: null, kind: null, decision: null, json: false };
  for (let i = 1; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--json') { a.json = true; continue; }
    if (!key.startsWith('--') || i + 1 >= argv.length) throw new Error('expected --option value: ' + key);
    const value = argv[++i];
    if (key === '--dir') a.dir = value;
    else if (key === '--kind') a.kind = value;
    else if (key === '--decision') a.decision = value;
    else throw new Error('unknown option ' + key);
  }
  if (a.command !== 'scan') throw new Error('only the scan command is supported');
  if (!a.dir) throw new Error('--dir is required');
  if (a.kind && !['sprt', 'spsa'].includes(a.kind)) throw new Error('unknown --kind');
  return a;
}

function main() {
  const a = parseArgs(process.argv.slice(2));
  const rows = filterExperiments(collectExperiments(a.dir), a);
  if (a.json) console.log(JSON.stringify(rows, null, 2));
  else for (const row of rows) console.log(formatExperimentRow(row));
  console.log(`search_experiments: ${rows.length} record(s)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
