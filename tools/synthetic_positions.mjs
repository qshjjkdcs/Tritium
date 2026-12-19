// Synthetic training-data generation v1 (LLM training techniques #3 +
// Training Acceleration Prompt §2.3): generate random legal-play positions
// with their played move — deterministic given a seed.
import { Chess } from '../tools/node_modules/chess.js/dist/esm/chess.js';

function lcg(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

export function generateRandomPositions(count, { seed = 1, maxPlies = 60 } = {}) {
  const rng = lcg(seed);
  const out = [];
  for (let g = 0; g < count; g++) {
    const chess = new Chess();
    for (let ply = 0; ply < maxPlies && !chess.isGameOver(); ply++) {
      const moves = chess.moves({ verbose: true });
      if (!moves.length) break;
      const m = moves[Math.floor(rng() * moves.length)];
      const uci = m.lan || (m.from + m.to + (m.promotion || ''));
      out.push({ game: g, ply, fen: chess.fen(), uci, side: chess.turn() });
      chess.move(m.san);
    }
  }
  return out;
}
