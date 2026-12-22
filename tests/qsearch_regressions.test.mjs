import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(join(root, 'src', 'search.cpp'), 'utf8');
const start = src.indexOf('Score Thread::qsearch(');
const end = src.indexOf('\n  void updatePV(', start);
assert.ok(start >= 0 && end > start, 'could not isolate qsearch source');
const qsearch = src.slice(start, end);

test('qsearch checks every quiet evasion after captures', () => {
  // Regression: the loop used to break after the first improving quiet check
  // evasion, skipping better legal evasions at the horizon.
  assert.equal(/if\s*\(pos\.checkers\s*&&\s*isQuiet\)\s*break/.test(qsearch), false);
});

test('qsearch marks fresh PV nodes as PV in TT', () => {
  // Regression: ttPV started false and was only inherited on a TT hit, so
  // fresh PV qsearch nodes were stored as non-PV.
  assert.match(qsearch, /bool\s+ttPV\s*=\s*IsPV\s*;/);
  assert.match(qsearch, /ttPV\s*\|=\s*ttEntry->wasPV\(\)/);
});
