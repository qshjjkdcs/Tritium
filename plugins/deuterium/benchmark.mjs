// Smoke benchmark on Tritium's own archived games. No persistent player model.
import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { connect } from './engine.mjs';
import { analyze, replay } from './coach.mjs';

const { records } = JSON.parse(readFileSync(new URL('../../BENCHMARKS/nnue_head/match.json', import.meta.url)));
const engine = await connect(process.argv[2]);
try {
  const counts = {};
  let decisions = 0, deeper = 0, ms = 0;
  for (const record of records) {
    const board = new Chess();
    for (const lan of [...record.opening.split(' ').slice(2), ...record.moves])
      board.move({ from: lan.slice(0,2), to: lan.slice(2,4), promotion: lan[4] });
    board.setHeader('Result', record.result);
    const moves = replay(board.pgn());
    for (const side of ['w','b']) {
      const start = performance.now();
      const { report } = await analyze(engine, moves, side, 6, { games: [] }, true);
      ms += performance.now() - start;
      decisions += report.decisions;
      deeper += report.records.filter(r => r.depth > 6).length;
      for (const [key,value] of Object.entries(report.counts)) counts[key] = (counts[key] ?? 0) + value;
    }
  }
  console.log(JSON.stringify({ games:records.length, decisions, deeper, counts, ms, meanMs:ms/decisions }));
} finally { engine.close(); }
