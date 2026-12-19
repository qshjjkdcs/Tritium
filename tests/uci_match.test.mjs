import test from 'node:test';
import assert from 'node:assert/strict';
import { openingFor, playLine } from '../tools/match_rules.mjs';

test('opening pairs and rotation', () => {
  assert.deepEqual([0, 1, 2, 3].map(i => openingFor(['a','b'], i, 2)), ['b','b','a','a']);
  assert.throws(() => openingFor([], 0, 1));
});

test('pawn mate in both directions and stalemate require no engine query', async () => {
  for (const [fen, result] of [
    ['8/8/8/8/8/1b6/1pk5/K7 w - - 0 1', '0-1'],
    ['k7/1PK5/1B6/8/8/8/8/8 b - - 0 1', '1-0'],
    ['7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', '1/2-1/2'],
  ]) {
    const game = await playLine('fen ' + fen, 1, assert.fail);
    assert.equal(game.result, result);
    assert.equal(game.reason, result.startsWith('1/2') ? 'stalemate' : 'checkmate');
  }
});

test('existing opening moves, Black first and mate on final ply', async () => {
  const turns = [];
  const game = await playLine('startpos moves f2f3', 3, (turn, position) => {
    turns.push(turn);
    assert.equal(position.split(' moves ').length, 2);
    return ['e7e5','g2g4','d8h4'][turns.length - 1];
  });
  assert.deepEqual(turns, ['b','w','b']);
  assert.equal(game.result, '0-1');
  assert.equal(game.reason, 'checkmate');
});

test('illegal moves and false no-move reports invalidate the match', async () => {
  for (const move of ['e2e5','0000','(none)','e2e4q'])
    await assert.rejects(playLine('startpos', 1, () => move));
  await assert.rejects(playLine('startpos moves a2a6', 1, assert.fail));
});

test('draw claims and cutoffs have distinct reasons', async () => {
  const cycle = ' g1f3 g8f6 f3g1 f6g8';
  assert.equal((await playLine('startpos moves' + cycle.repeat(2), 1, assert.fail)).reason, 'repetition');
  assert.equal((await playLine('startpos', 1, () => 'e2e4')).reason, 'ply-limit');
  assert.equal((await playLine('fen 7k/8/8/8/8/8/8/KR6 b - - 99 60', 1, turn => {
    assert.equal(turn, 'b');
    return 'h8g8';
  })).reason, 'fifty-move');
});
