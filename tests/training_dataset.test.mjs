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
