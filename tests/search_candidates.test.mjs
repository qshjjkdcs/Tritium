import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newCandidate, attachEvaluation, setCandidateStatus, summarizeCandidate,
  scanCandidates } from '../tools/search_candidates.mjs';

const sprt = {
  schema: 'tritium-search-sprt-v1', pin: 'p', config: { movetime: 30 },
  pairs: [{}, {}],
  summary: { pairs: 2, counts: [0,1,0,1,0], score: 0.5, elo: 0, llr: -0.02,
    decision: 'continue', bootstrap: { elo95: [-50, 50] } },
};

test('candidate records link a hypothesis to evaluated SPRT evidence', () => {
  const candidate = newCandidate({ parent: 'abc123', hypothesis: 'new pruning guard',
    change: 'test search.cpp gate', branch: 'search/hypothesis-a' });
  assert.equal(candidate.schema, 'tritium-search-candidate-v1');
  assert.equal(candidate.status, 'proposed');
  assert.equal(attachEvaluation(candidate, sprt, 'run.json').elo, 0);
  assert.equal(candidate.status, 'screening');
  assert.equal(candidate.evaluations[0].decision, 'continue');
  setCandidateStatus(candidate, 'inconclusive');
  assert.equal(candidate.status, 'inconclusive');
  assert.equal(summarizeCandidate(candidate).evaluations, 1);
  assert.throws(() => newCandidate({ parent: '', hypothesis: 'x', change: 'y' }), /parent/);
  assert.throws(() => attachEvaluation(candidate, { hello: 'world' }), /SPRT\/SPSA/);
  assert.throws(() => setCandidateStatus(candidate, 'adopted'), /invalid candidate status/);
});

test('candidate scanner finds nested records and ignores unrelated JSON', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tritium-candidates-'));
  try {
    mkdirSync(join(dir, 'nested'));
    const candidate = newCandidate({ parent: 'p1', hypothesis: 'h1', change: 'c1' });
    writeFileSync(join(dir, 'nested', 'one.json'), JSON.stringify(candidate));
    writeFileSync(join(dir, 'unrelated.json'), JSON.stringify({ hello: 1 }));
    const rows = scanCandidates(dir);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].hypothesis, 'h1');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
