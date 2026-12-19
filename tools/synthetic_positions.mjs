// Synthetic training-data generation v1 (LLM training techniques #3 +
// Training Acceleration Prompt §2.3): generate random legal-play positions
// with their played move — deterministic given a seed.
import { Chess } from '../tools/node_modules/chess.js/dist/esm/chess.js';

import { canonicalKey } from './training_dataset.mjs';
import { gamePhase } from './curriculum_weights.mjs';
import { createHash } from 'node:crypto';

function lcg(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

export function generateRandomPositions(count, { seed = 1, maxPlies = 60 } = {}) {
  if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(maxPlies)
      || maxPlies < 1 || !Number.isInteger(seed) || seed < 1 || seed > 0xffffffff)
    throw new RangeError('invalid synthetic generation configuration');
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

// Offline teacher queue only. Random moves are proposals, never policy labels.
// Independent, deterministic acceptance per position prevents resampling a
// rejected common opening until it passes.
export function teacherCandidates(count, {
  seed = 1, maxPlies = 60, reservedFens, rates = {}, samplerSeed = 2
} = {}) {
  if (!Array.isArray(reservedFens) || !Number.isInteger(samplerSeed)
      || samplerSeed < 1 || samplerSeed > 0xffffffff)
    throw new Error('supply a reserved FEN list and positive uint32 sampler seed');
  const acceptance = {opening:1, middlegame:1, endgame:1};
  for (const [phase, p] of Object.entries(rates)) {
    if (!Object.hasOwn(acceptance,phase) || !Number.isFinite(p) || p < 0 || p > 1)
      throw new Error('invalid phase acceptance rate');
    acceptance[phase] = p;
  }
  const reserved = new Set();
  for (const fen of reservedFens) {
    if (typeof fen !== 'string' || fen.trim().split(/\s+/).length !== 6)
      throw new Error('expected full reserved FEN');
    reserved.add(canonicalKey(new Chess(fen).fen()));
  }
  const rows = generateRandomPositions(count,{seed,maxPlies});
  const rejected = {reserved:0, duplicate:0, sampledOut:0};
  const candidates = [], seen = new Set();
  let board;
  for (const {game,ply,fen,uci,side} of rows) {
    if (!ply) board = new Chess();
    if (board.fen() !== fen || board.turn() !== side || board.isGameOver()
        || board.move({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4]}).lan !== uci)
      throw new Error('synthetic replay mismatch');
    const key = canonicalKey(fen);
    if (reserved.has(key)) { rejected.reserved++; continue; }
    if (seen.has(key)) { rejected.duplicate++; continue; }
    seen.add(key);
    const phase = gamePhase(fen);
    const u = createHash('sha256').update(samplerSeed + ':' + key).digest().readUInt32BE() / 2**32;
    if (u >= acceptance[phase]) { rejected.sampledOut++; continue; }
    candidates.push({game,ply,fen,phase});
  }
  const hash = list => createHash('sha256').update(JSON.stringify(list)).digest('hex');
  return { candidates, manifest: {
    schema:'synthetic-teacher-queue-v1', count, seed, maxPlies, samplerSeed, acceptance,
    reservedKeys:reserved.size, reservedDigest:hash([...reserved].sort()),
    proposed:rows.length, rejected, accepted:candidates.length, candidateDigest:hash(candidates)
  }};
}
