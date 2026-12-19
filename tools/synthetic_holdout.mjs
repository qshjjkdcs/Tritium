// Deterministic synthetic workload. No real player data.
import { Chess } from 'chess.js';
let seed = 1927;
function next(n) {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return Math.floor(seed / 4294967296 * n);
}
for (let i = 0; i < 600; ++i) {
  const board = new Chess();
  const moves = [];
  const first = i < 550 ? ['e2e4','e2e4','d2d4','c2c4'] : ['b2b3','g1f3'];
  board.move(first[next(first.length)]);
  moves.push(board.history({ verbose: true })[0].lan);
  for (let ply = 1; ply < 12; ++ply) {
    const legal = board.moves({ verbose: true });
    if (!legal.length) break;
    const move = legal[next(legal.length)];
    board.move(move);
    moves.push(move.lan);
  }
  console.log(i < 500 ? 'train' : 'test', i, 'w', ...moves);
}
