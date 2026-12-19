#!/usr/bin/env node
// Differential move-generation test: chess.js (independent rules) vs Tritium.
//
// Usage: node tools/differential_perft.mjs --engine ./Tritium --positions 16 --depth 2 --seed 1
//
// Deterministic positions: fixed special positions plus random positions
// reached by random legal play from startpos (chess.js). For each, compare
// chess.js perft(depth) with Tritium's `go perft depth` total node count.

import { Chess } from 'chess.js';
import { spawnSync } from 'node:child_process';

function parseArgs(argv) {
  const a = { engine: './Tritium', positions: 16, depth: 2, seed: 1 };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--engine') a.engine = argv[++i];
    else if (k === '--positions') a.positions = Number(argv[++i]);
    else if (k === '--depth') a.depth = Number(argv[++i]);
    else if (k === '--seed') a.seed = Number(argv[++i]);
    else throw new Error('Unknown argument ' + k);
  }
  if (!Number.isInteger(a.positions) || a.positions < 1 || !Number.isInteger(a.depth) || a.depth < 1)
    throw new Error('Invalid configuration');
  return a;
}

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function perftChess(chess, depth) {
  if (depth === 0) return 1;
  const moves = chess.moves({ verbose: true });
  if (depth === 1) return moves.length;
  let n = 0;
  for (const m of moves) {
    chess.move(m);
    n += perftChess(chess, depth - 1);
    chess.undo();
  }
  return n;
}

const FIXED = [
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
  '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
  'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1',
  'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8',
];

function makePositions(seed, count) {
  const rand = mulberry32(seed);
  const fens = [];
  const seen = new Set();
  const add = (f) => { if (!seen.has(f)) { seen.add(f); fens.push(f); } };
  for (const f of FIXED) add(f);
  while (fens.length < count) {
    const chess = new Chess();
    const target = 2 + Math.floor(rand() * 40);
    for (let i = 0; i < target; i++) {
      const ms = chess.moves({ verbose: true });
      if (!ms.length) break;
      chess.move(ms[Math.floor(rand() * ms.length)]);
    }
    add(chess.fen());
  }
  return fens.slice(0, count);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const positions = makePositions(args.seed, args.positions);

  let input = '';
  for (const fen of positions) input += `position fen ${fen}\ngo perft ${args.depth}\n`;
  input += 'quit\n';

  const res = spawnSync(args.engine, [], { input, encoding: 'utf8', timeout: 600000,
                                            maxBuffer: 256 * 1024 * 1024 });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error('Tritium failed: ' + (res.signal ?? res.status));
  const nodes = [];
  for (const line of res.stdout.split(/\r?\n/)) {
    const m = /^nodes: (\d+)$/.exec(line);
    if (m) nodes.push(Number(m[1]));
  }
  if (nodes.length !== positions.length)
    throw new Error(`expected ${positions.length} node lines, got ${nodes.length}`);

  let failures = 0;
  for (let i = 0; i < positions.length; i++) {
    const chess = new Chess(positions[i]);
    const expected = perftChess(chess, args.depth);
    if (expected !== nodes[i]) {
      failures++;
      console.log(`MISMATCH #${i}: depth ${args.depth} chess.js=${expected} tritium=${nodes[i]}`);
      console.log('  fen: ' + positions[i]);
    }
  }
  console.log(`differential perft: ${positions.length - failures}/${positions.length} positions matched ` +
              `(depth ${args.depth}, seed ${args.seed})`);
  if (failures) process.exitCode = 1;
}

main();
