import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectExperiments, filterExperiments, formatExperimentRow, summarizeRecord } from '../tools/search_experiments.mjs';

const config = {
  baseline: { sha256: 'a'.repeat(64) }, candidate: { sha256: 'b'.repeat(64) },
  optionsA: { Threads: 1 }, optionsB: { Threads: 1, LmrBase: 100 },
  movetime: 30, maxPlies: 300, seed: 17, openings: { count: 50, sha256: 'c'.repeat(64) },
  sprt: { elo0: 0, elo1: 5 },
};
const sprt = {
  schema: 'tritium-search-sprt-v1', pin: 'p', createdAt: '2026-12-28T16:00:00Z',
  updatedAt: '2026-12-28T16:10:00Z', config, pairs: [{}, {}],
  summary: { pairs: 2, counts: [0, 1, 0, 1, 0], score: 0.5, elo: 0, llr: -0.02,
    decision: 'continue', bootstrap: { elo95: [-50, 50] } },
};
const spsa = {
  schema: 'tritium-spsa-v1', signature: 's', createdAt: '2026-12-28T17:00:00Z',
  updatedAt: '2026-12-28T17:10:00Z',
  config: { exe: { sha256: 'd'.repeat(64) }, names: ['LmrBase'], pairs: 4, movetime: 30, seed: 17 },
  params: [{ name: 'LmrBase', value: 97 }],
  history: [{ plus: { score: 0.4375 }, minus: { score: 0.5 } }],
};

test('experiment index summarizes SPRT and SPSA records', () => {
  const s = summarizeRecord(sprt, 'a.json');
  assert.equal(s.kind, 'sprt');
  assert.equal(s.pairs, 2);
  assert.equal(s.decision, 'continue');
  assert.deepEqual(s.elo95, [-50, 50]);
  assert.equal(s.optionsB.LmrBase, 100);
  assert.equal(s.clock, null);
  const clocked = summarizeRecord({ ...sprt, config: { ...config, clock: { baseMs: 1000, incMs: 10 } } });
  assert.deepEqual(clocked.clock, { baseMs: 1000, incMs: 10 });
  const p = summarizeRecord(spsa, 'b.json');
  assert.equal(p.kind, 'spsa');
  assert.equal(p.iterations, 1);
  assert.deepEqual(p.params, [{ name: 'LmrBase', value: 97 }]);
  assert.equal(summarizeRecord({ hello: 'world' }), null);
});

test('scan finds nested JSON records and filters by kind/decision', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tritium-experiments-'));
  try {
    const nested = join(dir, 'nested'); mkdirSync(nested);
    writeFileSync(join(nested, 'one.json'), JSON.stringify(sprt));
    writeFileSync(join(dir, 'two.json'), JSON.stringify(spsa));
    writeFileSync(join(dir, 'unrelated.json'), JSON.stringify({ hello: 'world' }));
    writeFileSync(join(dir, 'broken.json'), '{not json');
    const all = collectExperiments(dir);
    assert.equal(all.length, 2);
    assert.equal(all[0].kind, 'spsa');
    assert.equal(filterExperiments(all, { kind: 'sprt' }).length, 1);
    assert.equal(filterExperiments(all, { decision: 'continue' })[0].kind, 'sprt');
    assert.match(formatExperimentRow(all[0]), /spsa.*iterations=1.*LmrBase=97/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
