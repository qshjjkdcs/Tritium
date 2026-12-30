// Run after npm ci --prefix tools --ignore-scripts and a fresh engine build.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { Chess } from 'chess.js';

const engine = spawn(process.argv[2] || './Tritium', [], { stdio: ['pipe', 'pipe', 'inherit'] });
const closed = once(engine, 'close');
const lines = createInterface({ input: engine.stdout })[Symbol.asyncIterator]();
let command = '';
let expired = false;
const watchdog = setTimeout(() => {
  expired = true;
  console.error('UCI gate timeout after', command);
  engine.kill();
}, 90000);

function send(text) {
  command = text;
  engine.stdin.write(text + '\n');
}

async function until(pattern) {
  const output = [];
  for (;;) {
    const { value, done } = await lines.next();
    assert(!done, 'Unexpected EOF after ' + command);
    output.push(value);
    if (pattern.test(value)) return output;
  }
}

let positions = 0, branches = 0, leaves = 0;
async function compare(board, position) {
  const expected = new Map();
  for (const move of board.moves({ verbose: true })) {
    board.move(move);
    expected.set(move.lan, board.moves().length);
    board.undo();
  }
  send('position ' + position);
  send('go perft 2');
  const output = await until(/^nodes: /);
  const actual = new Map();
  for (const line of output.slice(0, -1)) {
    if (!line.includes('->')) continue;
    const match = /^([a-h][1-8][a-h][1-8][qrbn]?) -> (\d+)$/.exec(line);
    assert(match, line);
    assert(!actual.has(match[1]), 'Duplicate move ' + line);
    actual.set(match[1], Number(match[2]));
  }
  const total = [...expected.values()].reduce((a,b) => a+b, 0);
  assert.deepEqual(actual, expected, position + ' / ' + board.fen());
  assert.equal(output.at(-1), 'nodes: ' + total, position);
  positions++;
  branches += expected.size;
  leaves += total;
}

try {
  send('uci');
  assert((await until(/^uciok$/)).some(line => /^id name Tritium\b/.test(line)));
  send('setoption name MultiPV value 2');
  for (const value of ['invalid', '1.5', 'nan', '1junk', '0', '999999999999999999999']) {
    send('setoption name MultiPV value ' + value);
  }
  send('setoption name UCI_Opponent value none none computer fixture');
  send('setoption name ContemptOverrides value fixture=oops');
  send('position startpos');
  send('go depth 3');
  const pv = await until(/^bestmove /);
  assert(pv.some(line => /^info depth 3 .*multipv 2 /.test(line)), 'Invalid input changed MultiPV');
  send('setoption name MultiPV value 1');
  // Guard against quiet qsearch leaves collapsing to cp0/draw in a clearly
  // material-advantaged position (regression class caught in the search work).
  send('position fen 4k3/8/8/8/8/8/8/3QK3 w - - 0 1');
  send('go depth 3');
  const materialSearch = await until(/^bestmove /);
  const materialInfo = materialSearch.findLast(line => /^info depth 3 /.test(line));
  assert(materialInfo, 'missing depth-3 score for material-advantage position');
  const materialScore = / score cp (-?\d+) /.exec(materialInfo);
  assert(materialScore && Number(materialScore[1]) > 100,
    'material-advantage search score unexpectedly collapsed: ' + materialInfo);
  // Interrupting a high-MultiPV search before every PV has a score must not
  // print uninitialized RootMove scores as bogus "mate 0" lines.
  send('setoption name MultiPV value 20');
  send('position fen r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
  send('go infinite');
  await new Promise(resolve => setTimeout(resolve, 0));
  send('stop');
  const stoppedSearch = await until(/^bestmove /);
  assert(!stoppedSearch.some(line => / score mate 0( |$)/.test(line)),
    'uninitialized RootMove score leaked as mate 0');
  send('setoption name MultiPV value 1');
  // Default-on QsStalemateFast must score the c2b3 stalemate leaf as a draw.
  // MultiPV exposes the move because it is not the best root move.
  send('setoption name MultiPV value 40');
  send('position fen 8/8/8/8/8/8/2Q5/k2K4 w - - 0 1');
  send('go depth 1');
  const stalemateSearch = await until(/^bestmove /);
  const stalemateInfo = stalemateSearch.find(line =>
    /^info depth 1 /.test(line) && / pv c2b3(?:\s|$)/.test(line));
  assert(stalemateInfo, 'missing depth-1 evaluation for c2b3 stalemate leaf');
  assert(/ score cp 0 /.test(stalemateInfo),
    'qs stalemate leaf was not scored as draw: ' + stalemateInfo);
  send('setoption name MultiPV value 1');
  // A zero-depth perft counts the root. Invalid limits must never start a search.
  send('go perft 0');
  assert.equal((await until(/^nodes: |^bestmove |^info depth /)).at(-1), 'nodes: 1');
  for (const bad of ['depth 0', 'depth -1', 'depth 3junk', 'perft', 'perft -1', 'perft 999999999999']) {
    send('go ' + bad);
    send('isready');
    const reply = await until(/^readyok$/);
    assert(reply.includes('info string invalid depth'), bad);
    assert(!reply.some(s => /^(nodes:|bestmove|info depth)/.test(s)), bad);
  }
  for (const count of [2, 1]) {
    send('setoption name Threads value ' + count);
    for (const fen of ['7k/6Q1/6K1/8/8/8/8/8 b - - 0 1', '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1']) {
      send('position fen ' + fen);
      send('go depth 3');
      assert.equal((await until(/^bestmove /)).at(-1), 'bestmove 0000');
      send('isready');
      assert.deepEqual(await until(/^readyok$/), ['readyok']);
    }
  }

  send('ucinewgame');
  send('isready');
  await until(/^readyok$/);

  const king = '4r1k1/8/8/8/8/8/8/3K4 w - - 0 1';
  send('position fen ' + king + ' moves d1e1');
  send('d');
  assert.equal((await until(/^FEN: /)).at(-1), 'FEN: ' + king, 'King entered check');

  // Reject inconsistent metadata before move generation. Keep the last good root.
  for (const bad of [
    '4k3/8/8/8/8/8/8/4K3 w K - 0 1',
    'r3k3/8/8/8/8/8/8/4K3 b k - 0 1',
    '4k3/8/8/4P3/8/8/8/4K3 w - d6 0 2',
    '4k3/8/3n4/3pP3/8/8/8/4K3 w - d6 0 2',
    '4k3/8/8/3pP3/8/8/8/4K3 w - d3 0 2',
    '4k3/8/8/8/8/8/4K3/4P3 w - - 0 1',
    '4k3/4R3/8/8/8/8/8/4K3 w - - 0 1',
    '8/8/8/8/8/8/4k3/4K3 w - - 0 1',
  ]) {
    send('position fen ' + bad);
    send('d');
    const reply = await until(/^FEN: /);
    assert(reply.includes('info string invalid fen'), bad);
    assert.equal(reply.at(-1), 'FEN: ' + king, bad);
  }

  for (const fen of [
    king,
    'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1',
    'r3k2r/8/8/8/8/8/5R2/4K3 b kq - 0 1',
    '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2',
    '4r1k1/8/8/3pP3/8/8/8/4K3 w - d6 0 2',
    '1r2k3/P7/8/8/8/8/7p/4K3 w - - 0 1',
    '4k3/8/8/8/1b6/8/4r3/4K3 w - - 0 1',
    '7k/6Q1/6K1/8/8/8/8/8 b - - 0 1',
    '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1',
    '4k3/8/8/8/8/8/8/4K3 b - - 99 90',
  ]) await compare(new Chess(fen), 'fen ' + fen);

  // Maximum legal-move count for a reachable position (Petrovic). Keeps
  // MoveList capacity and movegen completeness covered by the gate.
  const maxMovesFen = '1Q5R/4Q1K1/B1Q5/B4Q2/3Q4/NQ4Q1/Np2Q3/kbQ4R w - - 0 1';
  assert.equal(new Chess(maxMovesFen).moves().length, 218);
  send('position fen ' + maxMovesFen);
  send('go perft 1');
  const maxMovesOutput = await until(/^nodes: /);
  assert.equal(maxMovesOutput.at(-1), 'nodes: 218');

  for (const [fen, uci] of [
    ['r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'e1c1'],
    ['4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2', 'e5d6'],
    ['1r2k3/P7/8/8/8/8/7p/4K3 w - - 0 1', 'a7b8n'],
  ]) {
    const board = new Chess(fen);
    board.move(uci);
    await compare(board, 'fen ' + fen + ' moves ' + uci);
  }

  // Check both direct FEN loading and replay through the UCI parser.
  for (let seed of [17, 271, 65537]) {
    const board = new Chess();
    const history = [];
    for (let ply = 0; ply < 32; ++ply) {
      const legal = board.moves({ verbose: true });
      if (!legal.length) break;
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      const move = legal[seed % legal.length];
      board.move(move);
      history.push(move.lan);
      await compare(board, 'startpos moves ' + history.join(' '));
      if (ply % 4 === 3) await compare(board, 'fen ' + board.fen());
    }
  }

  const legal = new Set(new Chess().moves({ verbose: true }).map(m => m.lan));
  send('position startpos');
  for (const bad of ['wtime bad depth 7', 'btime', 'winc 2x', 'binc -1',
                     'wtime 9223372036854775807', 'winc 9223372036854775807',
                     'movestogo -1', 'movestogo 2147483648', 'nodes 0',
                     'nodes -1', 'movetime 1.2']) {
    send('go ' + bad);
    send('isready');
    const reply = await until(/^readyok$/);
    assert(reply.includes('info string invalid search limit'), bad);
    assert(!reply.some(s => /^(nodes:|bestmove|info depth)/.test(s)), bad);
  }

  // Bound work by completed iterations rather than a machine-specific duration.
  for (const [moves, limits, depth] of [
    ['', 'wtime 0 btime 0 depth 7', 1],
    ['', 'depth 7 movetime 0', 1],
    ['e2e4', 'btime 0 depth 7', 1],
    ['e2e4', 'wtime 0 btime 60000 winc 0 binc 10 movestogo 40 depth 3', 3],
    ['', 'wtime 60000 btime 0 depth 3', 3],
  ]) {
    const board = new Chess();
    if (moves) board.move(moves);
    send('position startpos' + (moves ? ' moves ' + moves : ''));
    send('go ' + limits);
    const output = await until(/^bestmove /);
    const depths = output.filter(s => /^info depth /.test(s)).map(s => Number(s.split(' ')[2]));
    assert.equal(Math.max(...depths), depth, limits);
    assert(board.moves({ verbose: true }).some(m => m.lan === output.at(-1).split(' ')[1]));
  }
  // A replacement search or configuration change must drain a pending
  // ponder before touching shared state, even without an explicit stop.
  for (const command of ['go depth 1', 'setoption name Threads value 2',
                         'ucinewgame', 'setoption name Threads value 1']) {
    send('position startpos');
    send('go ponder depth 1');
    await until(/^info depth 1 /);
    send(command);
    for (let i = 0; i < (command.startsWith('go ') ? 2 : 1); ++i)
      assert(legal.has((await until(/^bestmove /)).at(-1).split(' ')[1]), command);
    send('isready');
    assert.deepEqual(await until(/^readyok$/), ['readyok'], command);
  }
  send('go infinite');
  await until(/^info depth /);
  send('isready');
  assert(!(await until(/^readyok$/)).some(s => s.startsWith('bestmove ')));
  send('stop');
  assert(legal.has((await until(/^bestmove /)).at(-1).split(' ')[1]));
  send('isready');
  assert(!(await until(/^readyok$/)).some(s => s.startsWith('bestmove ')));
  send('quit');
  assert.deepEqual(await closed, [0, null]);
  assert(!expired);
  console.log({ positions, branches, leaves, interactiveUci: 'passed' });
} finally {
  clearTimeout(watchdog);
  if (engine.exitCode === null) engine.kill();
}
