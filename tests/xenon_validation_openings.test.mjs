import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadCandidates } from '../tools/xenon_validation_openings.mjs';
import { openingRoot } from '../tools/match_rules.mjs';

const sha256 = data => createHash('sha256').update(data).digest('hex');

test('opening derivation filters length, excluded roots and duplicate roots', () => {
  const dir = mkdtempSync(join(tmpdir(), 'xenon-validation-book-'));
  try {
    const rows = [
      'eco\tname\tpgn',
      'A00\tTest Opening One\t1. e4 e5 2. Nf3 Nc6 3. Bb5 a6',
      'A01\tTest Opening Duplicate\t1. e4 e5 2. Nf3 Nc6 3. Bb5 a6',
      'A02\tToo Short\t1. e4 e5',
      'A03\tTest Opening Excluded\t1. d4 d5 2. c4 e6 3. Nc3 Nf6',
      'A04\tTest Opening Two\t1. c4 c5 2. Nf3 Nc6 3. d4 cxd4',
    ];
    writeFileSync(join(dir, 'a.tsv'), rows.join('\n') + '\n');
    const excluded = new Set([openingRoot('startpos moves d2d4 d7d5 c2c4 e7e6 b1c3 g8f6')]);
    const loaded = loadCandidates(dir, 'unit-test', excluded);
    assert.equal(loaded.rows.length, 5);
    assert.equal(loaded.shortOrLong, 1);
    assert.equal(loaded.candidates.length, 2);
    assert.equal(new Set(loaded.candidates.map(c => c.root)).size, 2);
    assert.ok(loaded.candidates.every(c => !excluded.has(c.root)));
    for (const candidate of loaded.candidates) assert.match(candidate.opening, /^startpos moves /);
    assert.equal(loaded.fileHashes.length, 1);
    assert.equal(loaded.fileHashes[0].name, 'a.tsv');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('committed Xenon validation book is fresh, unique and hash-pinned', () => {
  const bookPath = resolve('BENCHMARKS/xenon_validation_2026-12-30/openings.json');
  const metadataPath = resolve('BENCHMARKS/xenon_validation_2026-12-30/metadata.json');
  const bookBytes = readFileSync(bookPath);
  const book = JSON.parse(bookBytes.toString('utf8'));
  const meta = JSON.parse(readFileSync(metadataPath, 'utf8'));
  const pilot = JSON.parse(readFileSync(resolve('BENCHMARKS/clock_pilot/openings.json'), 'utf8'));
  assert.equal(book.length, 1000);
  assert.equal(meta.selected, 1000);
  assert.equal(meta.salt, '2026-12-30-xenon-validation-v1');
  assert.equal(meta.source.eligibleUniqueRoots, 2397);
  assert.equal(meta.judge.evaluated, 1718);
  assert.equal(meta.judge.rejectedByEval, 718);
  assert.equal(sha256(bookBytes), meta.output.sha256);
  const roots = book.map(entry => openingRoot(entry.opening));
  assert.equal(new Set(roots).size, 1000);
  const pilotRoots = new Set(pilot.map(entry => openingRoot(entry.opening)));
  assert.ok(roots.every(root => !pilotRoots.has(root)));
  let previousRank = '';
  for (const entry of book) {
    assert.match(entry.opening, /^startpos moves /);
    const plies = entry.opening.split(/\s+/).length - 2;
    assert.ok(plies >= 6 && plies <= 14);
    assert.ok(Number.isFinite(entry.judge_cp) && Math.abs(entry.judge_cp) <= 45);
    assert.ok(entry.rank > previousRank);
    previousRank = entry.rank;
  }
});
