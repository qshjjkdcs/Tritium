import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../tools/node_modules/chess.js/dist/esm/chess.js';
import { selfPlayPgn } from '../tools/selfplay.mjs';

test('selfplay PGN carries provenance and replays', () => {
  const pgn = selfPlayPgn({ opening: 'startpos moves e2e4', moves: ['e7e5', 'g1f3'], result: '*', reason: 'test', versionId: 'v0001', gameId: 0 });
  assert.match(pgn, /\[Event "Tritium self-play"\]/);
  assert.match(pgn, /\[White "Tritium v0001"\]/);
  assert.match(pgn, /\[Termination "test"\]/);
  const b = new Chess();
  b.loadPgn(pgn);
  assert.equal(b.history().length, 3);
  assert.throws(() => selfPlayPgn({ opening: 'fen 8/8/8/8/8/8/8/8 w - - 0 1', moves: [], result: '*', versionId: 'v0' }));
});
