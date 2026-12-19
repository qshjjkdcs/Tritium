import test from 'node:test';
import assert from 'node:assert/strict';
import { convert } from '../tools/pgn_to_holdout.mjs';

function game(date, white, black, moves = '1. e4 e5 2. Nf3 Nc6 *') {
  return ['[White "' + white + '"]', '[Black "' + black + '"]',
    '[UTCDate "' + date + '"]', '[UTCTime "01:00:00"]', '', moves].join('\n');
}
const early = game('2025.12.01','B','A');
const late = game('2025.12.02','A','C','1. d4 d5 2. c4 e6 *');
const input = [late,early].join('\n\n');

test('target player follows colour and time, excluding duplicates and strangers', () => {
  const rows = [input,early,game('2025.12.03','Other','Another')].join('\n\n');
  assert.equal(convert(rows,{player:'A'}),
    'train g1 b e2e4 e7e5 g1f3 b8c6\ntest g0 w d2d4 d7d5 c2c4 e7e6\n');
  assert.match(convert(input), /^train g0 w .*?\ntest g1 w /);
});

test('reject ambiguous identity, unusable dates and unsafe splits', () => {
  for (const opts of [{player:'?'},{player:'A',side:'w'},{player:'Absent'},
    {side:'x'},{fraction:1},{fraction:0},{fraction:NaN}]) assert.throws(()=>convert(input,opts));
  for (const bad of [game('2025.12.03','A','A'),game('2025.02.31','A','B'),
    game('????.??.??','A','B'),game('2025.12.01','A','C')])
    assert.throws(()=>convert([early,bad].join('\n\n'),{player:'A'}));
});

test('equal timestamps never straddle the split', () => {
  const rows = convert([early,late,game('2025.12.02','A','D')].join('\n\n'),{player:'A'});
  assert.equal(rows.match(/^test /gm).length,2);
});
