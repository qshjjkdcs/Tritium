#!/usr/bin/env node
// Cross-check default QsStalemateFast=1 against the old full-check path
// (QsStalemate=1) on deterministic random legal positions at fixed depth.
import { Chess } from './node_modules/chess.js/dist/esm/chess.js';
import { UciEngine } from './uci_match.mjs';
import { pathToFileURL } from 'node:url';

export function* deterministicPositions(count = 80, seed = 0x9e3779b9,
                                        minPlies = 5, maxPlies = 34) {
  let s = seed >>> 0;
  const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return s >>> 0; };
  for (let i = 0; i < count; i++) {
    const board = new Chess();
    const plies = minPlies + rnd() % (maxPlies - minPlies + 1);
    for (let p = 0; p < plies; p++) {
      const moves = board.moves({ verbose: true });
      if (!moves.length) break;
      board.move(moves[rnd() % moves.length]);
    }
    yield board.fen();
  }
}

const infoScore = line => (/score (cp|mate) (-?\d+)/.exec(line) || [0, 0, 0]).slice(1).join(':');
const infoNodes = line => (/ nodes (\d+)/.exec(line) || [0, 0])[1];

export async function crosscheckStalemateFast(enginePath, {
  count = 80, depth = 4, seed = 0x9e3779b9, timeoutMs = 30000,
} = {}) {
  const fast = new UciEngine(enginePath, { options: {} });
  const full = new UciEngine(enginePath, { options: { QsStalemate: 1 } });
  const linesFast = [], linesFull = [];
  const originalFast = fast._line.bind(fast), originalFull = full._line.bind(full);
  fast._line = line => { linesFast.push(line); originalFast(line); };
  full._line = line => { linesFull.push(line); originalFull(line); };
  const mismatches = [];
  let checked = 0;
  try {
    await fast.init(); await full.init();
    await fast.newGame(); await full.newGame();
    for (const fen of deterministicPositions(count, seed)) {
      linesFast.length = 0; linesFull.length = 0;
      const waiterFast = fast.waitFor(l => /^bestmove/.test(l), timeoutMs);
      const waiterFull = full.waitFor(l => /^bestmove/.test(l), timeoutMs);
      fast.send('position fen ' + fen); fast.send('go depth ' + depth);
      full.send('position fen ' + fen); full.send('go depth ' + depth);
      const bmFast = await waiterFast, bmFull = await waiterFull;
      const depthLine = new RegExp('^info depth ' + depth + ' multipv 1 ');
      const infoFast = linesFast.filter(l => depthLine.test(l)).at(-1) || '';
      const infoFull = linesFull.filter(l => depthLine.test(l)).at(-1) || '';
      checked++;
      if (bmFast !== bmFull || infoScore(infoFast) !== infoScore(infoFull)
          || infoNodes(infoFast) !== infoNodes(infoFull)) {
        mismatches.push({ fen, fast: { bestmove: bmFast, score: infoScore(infoFast), nodes: infoNodes(infoFast) },
          full: { bestmove: bmFull, score: infoScore(infoFull), nodes: infoNodes(infoFull) } });
      }
    }
  } finally {
    fast.quit(); full.quit();
  }
  return { checked, matched: checked - mismatches.length, mismatches };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = { engine: './Tritium-tuning.exe', count: 80, depth: 4, seed: 0x9e3779b9 };
  for (let i = 2; i < process.argv.length; i++) {
    const key = process.argv[i];
    if (!key.startsWith('--') || i + 1 >= process.argv.length)
      throw new Error('expected --option value: ' + key);
    const name = key.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    if (!(name in a)) throw new Error('unknown option ' + key);
    a[name] = name === 'engine' ? process.argv[++i] : Number(process.argv[++i]);
  }
  const result = await crosscheckStalemateFast(a.engine, a);
  console.log(`QsStalemateFast vs full check: ${result.matched}/${result.checked} matched`);
  if (result.mismatches.length) {
    console.log(JSON.stringify(result.mismatches, null, 2));
    process.exitCode = 1;
  }
}
