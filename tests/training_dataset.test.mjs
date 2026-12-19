import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDataset, canonicalKey } from '../tools/training_dataset.mjs';

const game1 = `[Event "t"]
[Site "?"]
[Date "2026.01.01"]
[Round "1"]
[White "A"]
[Black "B"]
[Result "1-0"]

1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0`;

const game2 = `[Event "t"]
[Site "?"]
[Date "2026.01.01"]
[Round "2"]
[White "C"]
[Black "D"]
[Result "0-1"]

1. d4 d5 2. c4 e6 0-1`;

const variant = `[Event "t"]
[Site "?"]
[Date "2026.01.01"]
[Round "3"]
[White "E"]
[Black "F"]
[Result "*"]
[Variant "Chess960"]

1. e4 e5 *`;

test('canonicalKey drops move counters (keeps board, side, castling, ep)', () => {
  assert.equal(canonicalKey('8/8/8/8/8/8/8/K6k w - - 0 1'),
               canonicalKey('8/8/8/8/8/8/8/K6k w - - 7 45'));
  assert.notEqual(canonicalKey('8/8/8/8/8/8/8/K6k w - - 0 1'),
                  canonicalKey('8/8/8/8/8/8/8/K6k b - - 0 1'));
});

test('buildDataset skips variants, dedupes and splits by game', () => {
  const d = buildDataset([game1, game2, variant].join('\n\n'), { valFrac: 0, testFrac: 0, seed: 1 });
  assert.equal(d.stats.inputGames, 3);
  assert.equal(d.stats.skippedVariant, 1);
  assert.equal(d.stats.keptGames, 2);
  assert.equal(d.stats.records, 11); // 7 plies in game1 + 4 in game2
  assert.equal(d.stats.train, 11);
  assert.equal(d.stats.uniqueKeys, 10); // the two games share the start position
  assert.ok(d.records.every(r => r.split === 'train' && r.side && r.uci && r.key));

  const dup = buildDataset([game1, game1].join('\n\n'), { valFrac: 0, testFrac: 0, seed: 1 });
  assert.equal(dup.stats.records, 7);
  assert.equal(dup.stats.duplicates, 7);

  const sm = buildDataset([game1, game2].join('\n\n'), { valFrac: 0.5, testFrac: 0.5, seed: 3 });
  assert.equal(sm.stats.train + sm.stats.val + sm.stats.test, 11);
  const again = buildDataset([game1, game2].join('\n\n'), { valFrac: 0.5, testFrac: 0.5, seed: 3 });
  assert.deepEqual(sm.records.map(r => r.split), again.records.map(r => r.split));
});

test('game assignment survives reordered files and changed headers', () => {
  const a = '[Event "a"]\n\n1. e4 e5 2. Nf3 *';
  const b = '[Event "b"]\n\n1. e4 c5 2. Nf3 *';
  for (const seed of [1, 4]) {
    const opts = { seed, testFrac: 0.5, valFrac: 0 };
    const forward = buildDataset([a,b].join('\n\n'), opts);
    const reverse = buildDataset([b,a.replace('"a"', '"renamed"')].join('\n\n'), opts);
    const membership = ds => ds.records.map(r => [r.uci,r.split,r.fen].join('|')).sort();
    assert.deepEqual(membership(forward), membership(reverse));
    if (seed === 1) {
      assert.equal(reverse.stats.sharedPositionKeys, 2);
      assert.equal(reverse.stats.crossSplitDuplicates, 1);
      assert.equal(reverse.records.find(r => r.uci === 'e2e4').split, 'train');
      const train = buildDataset(a, opts);
      assert.deepEqual(membership(train), membership({records: reverse.records.filter(r => r.split === 'train')}));
    }
  }
});

test('repeated boards preserve clock and occurrence, with exact pre-move FEN', () => {
  const d = buildDataset('[Event "cycle"]\n\n1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 *');
  assert.equal(d.records.length, 5);
  const last = d.records[4];
  assert.equal(last.key, d.records[0].key);
  assert.equal(last.repetition, 2);
  assert.equal(last.fen, d.records[0].fen.replace(' 0 1', ' 4 3'));
  assert.equal(last.gameKey, d.records[0].gameKey);
});

test('reject invalid fractions before loading any cache', () => {
  for (const options of [{testFrac:NaN}, {valFrac:-0.1}, {seed:Infinity},
    {testFrac:0.7,valFrac:0.4}])
    assert.throws(() => buildDataset(game1, options), /invalid split/);
});

test('versioned cache round trips, recovers from truncation and separates seeds', async () => {
  const fs = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const cacheDir = fs.mkdtempSync(join(tmpdir(), 'tritium-dataset-'));
  try {
    const first = buildDataset(game1, { cacheDir });
    assert.deepEqual(buildDataset(game1, { cacheDir }), first);
    fs.writeFileSync(join(cacheDir,fs.readdirSync(cacheDir)[0]), '{');
    assert.deepEqual(buildDataset(game1, { cacheDir }), first);
    buildDataset(game1, { cacheDir, seed: 2 });
    const strict = buildDataset(game1, {cacheDir, disjointPositions:true});
    assert.equal(strict.stats.schema, 'position-disjoint-v1');
    assert.equal(fs.readdirSync(cacheDir).length, 3);
  } finally {
    for (const file of fs.readdirSync(cacheDir)) fs.unlinkSync(join(cacheDir,file));
    fs.rmdirSync(cacheDir);
  }
});

test('strict position holdout blocks alternate replies without changing training', () => {
  const a = '[Event "a"]\n\n1. e4 e5 2. Nf3 *';
  const b = '[Event "b"]\n\n1. e4 c5 2. Nf3 *';
  const input = a+'\n\n'+b;
  for (const valFrac of [0,0.5]) {
    const opts = {seed:1,valFrac,testFrac:0.5-valFrac};
    const strict = buildDataset(input,{...opts,disjointPositions:true});
    assert.equal(strict.stats.excludedRows,2);
    assert.equal(strict.stats.sharedPositionKeys,2);
    const train = ds => ds.records.filter(r=>r.split==='train');
    assert.deepEqual(train(strict),train(buildDataset(input,opts)));
    const keys = new Set(train(strict).map(r=>r.key));
    const held = strict.records.filter(r=>r.split!=='train');
    assert.equal(held.length,1);
    assert.ok(held.every(r=>!keys.has(r.key)));
  }
});
