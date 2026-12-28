#!/usr/bin/env node
// Persistent candidate/lineage notes for search experiments.
// This tool never edits engine defaults or promotes a candidate.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { summarizeRecord } from './search_experiments.mjs';

export const CANDIDATE_SCHEMA = 'tritium-search-candidate-v1';
export const CANDIDATE_STATUSES = ['proposed', 'screening', 'inconclusive', 'rejected', 'accepted'];

const nonempty = (x, name) => {
  if (typeof x !== 'string' || !x.trim()) throw new Error(name + ' must be a non-empty string');
  return x.trim();
};

export function newCandidate({ hypothesis, change, parent, branch = null, notes = '' }) {
  return {
    schema: CANDIDATE_SCHEMA,
    createdAt: new Date().toISOString(),
    parent: nonempty(parent, 'parent'),
    branch: branch ? nonempty(branch, 'branch') : null,
    hypothesis: nonempty(hypothesis, 'hypothesis'),
    change: nonempty(change, 'change'),
    notes: String(notes ?? ''),
    status: 'proposed',
    evaluations: [],
  };
}

export function attachEvaluation(candidate, record, recordPath = null) {
  if (!candidate || candidate.schema !== CANDIDATE_SCHEMA)
    throw new Error('not a ' + CANDIDATE_SCHEMA + ' record');
  const summary = summarizeRecord(record, recordPath);
  if (!summary || !['sprt', 'spsa'].includes(summary.kind))
    throw new Error('experiment must be a SPRT/SPSA record');
  candidate.evaluations.push({
    kind: summary.kind, file: recordPath, pin: summary.pin ?? null,
    decision: summary.decision ?? null, pairs: summary.pairs ?? null,
    counts: summary.counts ?? null, score: summary.score ?? null,
    elo: summary.elo ?? null, llr: summary.llr ?? null, elo95: summary.elo95 ?? null,
  });
  if (candidate.status === 'proposed') candidate.status = 'screening';
  return candidate.evaluations[candidate.evaluations.length - 1];
}

export function setCandidateStatus(candidate, status) {
  if (!candidate || candidate.schema !== CANDIDATE_SCHEMA) throw new Error('not a candidate record');
  if (!CANDIDATE_STATUSES.includes(status)) throw new Error('invalid candidate status: ' + status);
  candidate.status = status;
  return candidate;
}

export function summarizeCandidate(candidate) {
  if (!candidate || candidate.schema !== CANDIDATE_SCHEMA) return null;
  return {
    schema: candidate.schema, createdAt: candidate.createdAt ?? null, parent: candidate.parent,
    branch: candidate.branch ?? null, hypothesis: candidate.hypothesis,
    change: candidate.change, status: candidate.status,
    evaluations: candidate.evaluations?.length ?? 0,
    last: candidate.evaluations?.at(-1) ?? null,
  };
}

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const a = { cmd };
  for (let i = 0; i < rest.length; i++) {
    const key = rest[i];
    if (key === '--json') { a.json = true; continue; }
    if (!key.startsWith('--') || i + 1 >= rest.length) throw new Error('expected --option value: ' + key);
    a[key.slice(2)] = rest[++i];
  }
  return a;
}

const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
function writeJson(path, value) {
  mkdirSync(dirname(resolve(path)), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
}

export function scanCandidates(dir) {
  const found = [];
  const visit = d => {
    let entries;
    try { entries = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const path = join(d, entry.name);
      if (entry.isDirectory()) visit(path);
      else if (entry.name.endsWith('.json')) {
        try {
          const record = readJson(path);
          const summary = summarizeCandidate(record);
          if (summary) found.push({ path, ...summary });
        } catch {}
      }
    }
  };
  visit(dir);
  found.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return found;
}

function main() {
  const a = parseArgs(process.argv.slice(2));
  if (a.cmd === 'new') {
    if (!a.out || !a.hypothesis || !a.change || !a.parent)
      throw new Error('new requires --out --hypothesis --change --parent');
    const candidate = newCandidate({ hypothesis: a.hypothesis, change: a.change, parent: a.parent,
      branch: a.branch ?? null, notes: a.notes ?? '' });
    writeJson(a.out, candidate);
    console.log('candidate: ' + a.out);
  } else if (a.cmd === 'attach') {
    if (!a.candidate || !a.experiment) throw new Error('attach requires --candidate --experiment');
    if (!existsSync(a.candidate) || !existsSync(a.experiment)) throw new Error('candidate or experiment missing');
    const candidate = readJson(a.candidate);
    attachEvaluation(candidate, readJson(a.experiment), resolve(a.experiment));
    writeJson(a.candidate, candidate);
  } else if (a.cmd === 'status') {
    if (!a.candidate || !a.status) throw new Error('status requires --candidate --status');
    const candidate = readJson(a.candidate);
    setCandidateStatus(candidate, a.status);
    writeJson(a.candidate, candidate);
  } else if (a.cmd === 'list') {
    if (!a.dir) throw new Error('list requires --dir');
    const rows = scanCandidates(a.dir);
    if (a.json) console.log(JSON.stringify(rows, null, 2));
    else for (const row of rows)
      console.log(`${row.createdAt} ${row.status} ${row.path} :: ${row.hypothesis}`);
  } else {
    console.log('usage: node tools/search_candidates.mjs new --out FILE --parent REF --hypothesis TEXT --change TEXT [--branch NAME]\n'
      + '       node tools/search_candidates.mjs attach --candidate FILE --experiment SPRT_OR_SPSA_JSON\n'
      + '       node tools/search_candidates.mjs status --candidate FILE --status ' + CANDIDATE_STATUSES.join('|') + '\n'
      + '       node tools/search_candidates.mjs list --dir DIR [--json]');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
