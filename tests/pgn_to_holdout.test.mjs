import test from 'node:test';
import assert from 'node:assert/strict';
import { convert } from '../tools/pgn_to_holdout.mjs';

function game(date, white, black, moves = '1. e4 e5 2. Nf3 Nc6 *') {
  return ['[White "' + white + '"]', '[Black "' + black + '"]',
    '[UTCDate "' + date + '"]', '[UTCTime "01:00:00"]', '[UTCEndDate "' + date + '"]', '[UTCEndTime "01:04:00"]', '', moves].join('\n');
}
const early = game('2025.12.01','B','A');
const late = game('2025.12.02','A','C','1. d4 d5 2. c4 e6 *');
const input = [late,early].join('\n\n');

test('target player follows colour and time, excluding duplicates and strangers', () => {
  const rows = [input,early,game('2025.12.03','Other','Another')].join('\n\n');
  assert.equal(convert(rows,{player:'A'}),
    'train g1 b e2e4 e7e5 g1f3 b8c6\ntest g0 w d2d4 d7d5 c2c4 e7e6\n');
  assert.match(convert(input,{legacy:true,side:'w'}), /^train g0 w .*?\ntest g1 w /);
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

test('implicit or side-only mixed-player evaluation is disabled', () => {
  for (const opts of [{},{side:'w'},{legacy:true},{legacy:true,player:'A'}])
    assert.throws(()=>convert(input,opts));
});

test('require training completion before the first test decision', () => {
  const missing = input.replaceAll(/^\[UTCEnd.*\]\n/gm,'');
  assert.throws(()=>convert(missing,{player:'A'}), /completion/);
  assert.equal(convert(missing,{player:'A',assumeNonOverlap:true}),convert(input,{player:'A'}));
  for (const end of ['00:30:00','01:00:00','02:00:00']) {
    const overlap = input.replace('UTCEndDate "2025.12.01"', 'UTCEndDate "2025.12.02"')
      .replaceAll('01:04:00',end);
    if (end === '00:30:00') assert.throws(()=>convert(overlap,{player:'A'}),/before start/);
    else assert.throws(()=>convert(overlap,{player:'A',assumeNonOverlap:true}),/overlap/);
  }
});

test('same source game cannot be relabelled across the split', () => {
  const tagged = input.replaceAll('[White', '[GameId "same"]\n[White');
  assert.throws(()=>convert(tagged,{player:'A'}),/conflicting/);
});

test('date boundaries filter chronological player games', () => {
  const rows = [input, early, game('2025.12.03','A','D','1. c4 e5 2. Nc3 Nf6 *')].join('\n\n');
  const out = convert(rows, {player:'A', from:'2025-12-02T00:00:00Z'});
  const lines = out.trim().split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].startsWith('train ') && lines[1].startsWith('test '));
  assert.throws(() => convert(rows, {player:'A', from:'not-a-date'}));
});

test('UTC windows reject ambiguous dates and games crossing the upper cutoff', () => {
  for (const from of ['2025-02-30','2025-11-30T00:00:00'])
    assert.throws(()=>convert(input,{player:'A',from}),/boundary/);
  assert.throws(()=>convert(input,{legacy:true,side:'w',from:'2025-11-30'}),/boundary/);
  assert.throws(()=>convert(input,{player:'A',to:'2025-12-02T01:03:00Z'}),/cutoff/);
  assert.equal(convert(input,{player:'A',to:'2025-12-03'}),convert(input,{player:'A'}));
});

test('a fixed cutoff holds out the entire later period and never moves as games arrive', () => {
  const opts = {player:'A',testFrom:'2025-12-02'};
  const more = input+'\n\n'+game('2025.12.03','A','B');
  assert.equal(convert(more,opts).split('\n')[0],convert(input,opts).split('\n')[0]);
  assert.equal(convert(more,opts).match(/^test /gm).length,2);
  for (const patch of [{fraction:0.8},{testFrom:'2025-12-04'},{testFrom:'2025-12-01'}])
    assert.throws(()=>convert(more,{...opts,...patch}));
  const cross = input.replace('UTCEndDate "2025.12.01"','UTCEndDate "2025.12.02"')
    .replaceAll('01:04:00','00:20:00');
  assert.throws(()=>convert(cross.replace('00:20:00','01:04:00'),opts),/overlap/);
});
