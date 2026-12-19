import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('donations_to_dataset bridge reads jsonl and reports dataset stats', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'don-'));
  try {
    const f = path.join(dir, 'donations.jsonl');
    writeFileSync(f, JSON.stringify({ pgn: '[Event "t"]\n\n1. e4 e5 2. Nf3 Nc6 *' }) + '\n');
    const r = spawnSync(process.execPath, ['tools/donations_to_dataset.mjs', f], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const j = JSON.parse(r.stdout);
    assert.equal(j.donations, 1);
    assert.equal(j.inputGames, 1);
    assert.equal(j.records, 4);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a partially written queue produces no training statistics or private output', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'don-'));
  try {
    const file = path.join(dir, 'partial.jsonl');
    for (const bad of ['{"pgn":"private', '{"private":true}', '{"pgn":42}', '{"pgn":" "}']) {
      writeFileSync(file, JSON.stringify({pgn:'1. e4 e5 *'})+'\n'+bad);
      const r = spawnSync(process.execPath, ['tools/donations_to_dataset.mjs', file], {encoding:'utf8'});
      assert.notEqual(r.status,0);
      assert.equal(r.stdout,'');
      assert.doesNotMatch(r.stderr,/private/);
    }
  } finally { rmSync(dir, {recursive:true,force:true}); }
});
