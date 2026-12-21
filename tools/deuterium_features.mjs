// HEURISTIC features and mistake-category labels for real PGN rows.
//
// IMPORTANT: nothing here is an engine evaluation or a human annotation. Labels come
// from deterministic, explainable rules (material/attack scan, static activity proxy,
// opening-principle flags). They are noisy and documented as such in the model package.
import {
  initialState, parseSanMove, applyMove, moveToUci, moveToSan, inCheck, isSquareAttacked,
  sq, fileOf, rankOf, pieceType, pieceColor, onBoard,
} from './deuterium_chess.mjs';
import { FEATURE_INDEX, NUM_FEATURES, CATEGORIES, LABEL_VERSION } from './deuterium_schema.mjs';
import { clamp } from './deuterium_util.mjs';

// Material values in centipawns (king = 0: kings are never captured).
export const PIECE_VALUES_CP = [0, 100, 320, 330, 500, 900, 0, 0, 0, 100, 320, 330, 500, 900, 0];
export const MOVED_PIECE_VALUES_CP = [0, 100, 320, 330, 500, 900, 1000, 0, 0, 100, 320, 330, 500, 900, 1000];

const KNIGHT_OFFSETS = [33, 31, 18, 14, -33, -31, -18, -14];
const KING_OFFSETS = [16, -16, 1, -1, 17, 15, -15, -17];
const BISHOP_DIRS = [17, 15, -15, -17];
const ROOK_DIRS = [16, -16, 1, -1];
const CENTER_PAWN_SQUARES = [[sq(3, 3), sq(4, 3)], [sq(3, 4), sq(4, 4)]]; // d4/e4, d5/e5
const HOME_MINOR_SQUARES = [[sq(1, 0), sq(6, 0), sq(2, 0), sq(5, 0)], [sq(1, 7), sq(6, 7), sq(2, 7), sq(5, 7)]];
const CASTLED_KING_SQUARES = [[sq(6, 0), sq(2, 0)], [sq(6, 7), sq(2, 7)]];

// Simplified piece-square tables (centipawns), listed from rank 8 to rank 1 for White.
// These are generic hand-written positional priors, not learned weights and not an engine.
const PST_ROWS_FROM_RANK8 = {
  1: [ // pawn
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
    5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0,
    5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0,
  ],
  2: [ // knight
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -30, 0, 10, 15, 15, 10, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30,
    -30, 5, 10, 15, 15, 10, 5, -30,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50,
  ],
  3: [ // bishop
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 10, 10, 5, 0, -10,
    -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20,
  ],
  4: [ // rook
    0, 0, 0, 0, 0, 0, 0, 0,
    5, 10, 10, 10, 10, 10, 10, 5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    0, 0, 0, 5, 5, 0, 0, 0,
  ],
  5: [ // queen
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 5, 5, 5, 0, -10,
    -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5,
    -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20,
  ],
  6: [ // king (middlegame bias; castling gets an explicit bonus below)
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -10, -20, -20, -20, -20, -20, -20, -10,
    20, 20, 0, 0, 0, 0, 20, 20,
    20, 30, 10, 0, 0, 10, 30, 20,
  ],
};
for (const key of Object.keys(PST_ROWS_FROM_RANK8)) {
  if (PST_ROWS_FROM_RANK8[key].length !== 64) throw new Error('internal error: PST size');
}

export function materialCp(state, color) {
  let total = 0;
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = state.board[sq(f, r)];
      if (p !== 0 && pieceColor(p) === color) total += PIECE_VALUES_CP[p];
    }
  }
  return total;
}

// Simple static positional terms (no search): piece-square tables, central pawns,
// developed minor pieces, castled king, doubled/isolated pawns. Deliberately crude
// hand-written priors, documented as heuristic (NOT an engine evaluation).
export function activityCp(state, color) {
  const board = state.board;
  const pawn = (color << 3) | 1;
  let score = 0;
  // Piece-square tables (mirrored vertically for Black).
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[sq(f, r)];
      if (p === 0 || pieceColor(p) !== color) continue;
      const t = pieceType(p);
      if (t >= 1 && t <= 6) {
        const table = PST_ROWS_FROM_RANK8[t];
        score += color === 0 ? table[(7 - r) * 8 + f] : table[r * 8 + f];
      }
    }
  }
  for (const s of CENTER_PAWN_SQUARES[color]) if (board[s] === pawn) score += 20;

  let minors = 0;
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[sq(f, r)];
      if (p !== 0 && pieceColor(p) === color && (pieceType(p) === 2 || pieceType(p) === 3)) minors++;
    }
  }
  let undeveloped = 0;
  for (const s of HOME_MINOR_SQUARES[color]) {
    const p = board[s];
    if (p !== 0 && pieceColor(p) === color && (pieceType(p) === 2 || pieceType(p) === 3)) undeveloped++;
  }
  score += (minors - undeveloped) * 15;

  const kingPiece = (color << 3) | 6;
  if (CASTLED_KING_SQUARES[color].some((s) => board[s] === kingPiece)) score += 30;

  const pawnsByFile = new Array(8).fill(0);
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) if (board[sq(f, r)] === pawn) pawnsByFile[f]++;
  }
  for (let f = 0; f < 8; f++) {
    if (pawnsByFile[f] > 1) score -= (pawnsByFile[f] - 1) * 15;
    if (pawnsByFile[f] > 0) {
      const left = f > 0 ? pawnsByFile[f - 1] : 0;
      const right = f < 7 ? pawnsByFile[f + 1] : 0;
      if (left === 0 && right === 0) score -= pawnsByFile[f] * 12;
    }
  }
  return score;
}

// Static eval proxy in centipawns from `forColor`'s point of view. NOT an engine eval.
export function staticEvalCp(state, forColor) {
  const other = forColor ^ 1;
  return (materialCp(state, forColor) - materialCp(state, other)) + (activityCp(state, forColor) - activityCp(state, other));
}

export function nonPawnMaterialCp(state) {
  let total = 0;
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = state.board[sq(f, r)];
      if (p === 0) continue;
      const t = pieceType(p);
      if (t >= 2 && t <= 5) total += PIECE_VALUES_CP[p];
    }
  }
  return total;
}

export function phaseOf(state, ply) {
  if (ply <= 20) return 'opening';
  if (nonPawnMaterialCp(state) <= 2600 || ply >= 100) return 'endgame';
  return 'middlegame';
}

// Attack map used by the hanging-material heuristic: for each square, cheapest attacker
// value for each colour. Pins, x-rays beyond the first blocker and discovered attacks are
// NOT modelled.
export function computeAttackMaps(state) {
  const board = state.board;
  const attacked = [new Uint8Array(128), new Uint8Array(128)];
  const minValue = [new Int16Array(128).fill(9999), new Int16Array(128).fill(9999)];
  const mark = (color, target, value) => {
    attacked[color][target] = 1;
    if (value < minValue[color][target]) minValue[color][target] = value;
  };
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const from = sq(f, r);
      const p = board[from];
      if (p === 0) continue;
      const color = pieceColor(p);
      const type = pieceType(p);
      const value = PIECE_VALUES_CP[p];
      if (type === 1) {
        const dirs = color === 0 ? [15, 17] : [-15, -17];
        for (const d of dirs) { const t = from + d; if (onBoard(t)) mark(color, t, value); }
      } else if (type === 2) {
        for (const d of KNIGHT_OFFSETS) { const t = from + d; if (onBoard(t)) mark(color, t, value); }
      } else if (type === 6) {
        for (const d of KING_OFFSETS) { const t = from + d; if (onBoard(t)) mark(color, t, value); }
      } else {
        const dirs = type === 3 ? BISHOP_DIRS : type === 4 ? ROOK_DIRS : BISHOP_DIRS.concat(ROOK_DIRS);
        for (const d of dirs) {
          let t = from + d;
          while (onBoard(t)) {
            mark(color, t, value);
            if (board[t] !== 0) break;
            t += d;
          }
        }
      }
    }
  }
  return { attacked, minValue };
}

// Maximum material (cp) `attackerColor` could win with one capture according to the
// static attack/defence scan. A victim is "hanging" if it is undefended, or if the
// cheapest attacker is worth less than the victim. Returns 0 if no profitable capture.
export function threatGainCp(state, attackerColor) {
  const { attacked, minValue } = computeAttackMaps(state);
  const victimColor = attackerColor ^ 1;
  let best = 0;
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const s = sq(f, r);
      const victim = state.board[s];
      if (victim === 0 || pieceColor(victim) !== victimColor) continue;
      const type = pieceType(victim);
      if (type === 6) continue;
      if (!attacked[attackerColor][s]) continue;
      const victimValue = PIECE_VALUES_CP[victim];
      const cheapestAttacker = minValue[attackerColor][s];
      const defended = attacked[victimColor][s] === 1;
      const gain = defended ? Math.max(0, victimValue - cheapestAttacker) : victimValue;
      if (gain > best) best = gain;
    }
  }
  return best;
}

// Time-control classification following Lichess conventions:
// estimated duration = initial + 40 * increment.
export function classifyTimeControl(timeControl, speedHeader) {
  const raw = typeof timeControl === 'string' ? timeControl.trim() : '';
  const match = /^(\d+)(?:\+(\d+))?$/.exec(raw);
  if (match) {
    const baseSeconds = Number(match[1]);
    const incrementSeconds = Number(match[2] || 0);
    const estimatedSeconds = baseSeconds + 40 * incrementSeconds;
    const tcClass = estimatedSeconds < 179 ? 'bullet' : estimatedSeconds < 479 ? 'blitz'
      : estimatedSeconds < 1499 ? 'rapid' : 'classical';
    return { tcClass, baseSeconds, incrementSeconds, estimatedSeconds, knownBase: baseSeconds > 0 };
  }
  const speed = typeof speedHeader === 'string' ? speedHeader.trim().toLowerCase() : '';
  if (['bullet', 'blitz', 'rapid', 'classical'].includes(speed)) {
    return { tcClass: speed, baseSeconds: 0, incrementSeconds: 0, estimatedSeconds: null, knownBase: false };
  }
  return { tcClass: 'unknown', baseSeconds: 0, incrementSeconds: 0, estimatedSeconds: null, knownBase: false };
}

function parseElo(value) {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  if (!/^\d{3,4}$/.test(s)) return null;
  const n = Number(s);
  return n >= 100 && n <= 3500 ? n : null;
}

function emptyFeatures() {
  return new Array(NUM_FEATURES).fill(0);
}

// Build one feature vector per played move of `game` until the PGN move list stops
// parsing. Moves are { san, clockSeconds? }. Rows carry HEURISTIC labels and evidence.
export function extractRowsFromGame(game, options = {}) {
  const headers = game.headers || {};
  const moves = game.moves || [];
  const gameId = options.gameId || game.gameId || `game-${game.index ?? 0}`;
  const sourceFile = options.sourceFile || null;
  const ratings = [parseElo(headers.WhiteElo), parseElo(headers.BlackElo)];
  const tc = classifyTimeControl(headers.TimeControl, headers.Speed);

  const rows = [];
  const warnings = [];
  let state = initialState();
  const previousOwnMove = [null, null];
  const lastClock = [null, null];
  const inferredBase = [tc.knownBase ? tc.baseSeconds : null, tc.knownBase ? tc.baseSeconds : null];

  for (let i = 0; i < moves.length; i++) {
    const moveRecord = moves[i];
    const move = parseSanMove(state, moveRecord.san);
    if (!move) {
      warnings.push(`illegal or unparseable SAN "${moveRecord.san}" at ply ${i + 1}`);
      break;
    }
    const mover = state.turn;
    const opponent = mover ^ 1;
    const ply = i + 1;
    const fullmove = state.fullmove;
    const phase = phaseOf(state, ply);

    const clock = Number.isFinite(moveRecord.clockSeconds) ? moveRecord.clockSeconds : null;
    const prevClock = lastClock[mover];
    if (clock !== null && inferredBase[mover] === null) inferredBase[mover] = clock; // fallback when TimeControl is absent
    const base = inferredBase[mover] || 0;
    const hasClock = clock !== null && base > 0 ? 1 : 0;
    const timeLeftFraction = hasClock ? clamp(clock / base, 0, 1.2) : 0.5;
    const timeSpentFraction = hasClock && prevClock !== null ? clamp(prevClock - clock, 0, base) / base : 0;
    const isTimePressure = hasClock && timeLeftFraction < 0.15 ? 1 : 0;

    const moverRating = ratings[mover];
    const opponentRating = ratings[opponent];
    const ratingMissing = moverRating === null ? 1 : 0;
    const ratingNorm = clamp(((moverRating ?? 1500) - 1500) / 500, -1.2, 1.2);
    const ratingDiffNorm = moverRating !== null && opponentRating !== null
      ? clamp((moverRating - opponentRating) / 400, -1.5, 1.5) : 0;

    const evalBefore = staticEvalCp(state, mover);
    const materialBefore = materialCp(state, mover) - materialCp(state, opponent);
    const inCheckBefore = inCheck(state, mover) ? 1 : 0;
    const threatAgainstMover = threatGainCp(state, opponent);
    const captureGainBefore = threatGainCp(state, mover);

    const afterOwn = applyMove(state, move);
    const type = pieceType(move.piece);
    const isCastle = move.flags.includes('k') || move.flags.includes('q');
    const isCheckAfter = inCheck(afterOwn, opponent) ? 1 : 0;

    const x = emptyFeatures();
    x[FEATURE_INDEX.ratingNorm] = ratingNorm;
    x[FEATURE_INDEX.ratingMissing] = ratingMissing;
    x[FEATURE_INDEX.ratingDiffNorm] = ratingDiffNorm;
    x[FEATURE_INDEX.tcBullet] = tc.tcClass === 'bullet' ? 1 : 0;
    x[FEATURE_INDEX.tcBlitz] = tc.tcClass === 'blitz' ? 1 : 0;
    x[FEATURE_INDEX.tcRapid] = tc.tcClass === 'rapid' ? 1 : 0;
    x[FEATURE_INDEX.tcClassical] = tc.tcClass === 'classical' ? 1 : 0;
    x[FEATURE_INDEX.tcUnknown] = tc.tcClass === 'unknown' ? 1 : 0;
    x[FEATURE_INDEX.initialMinutesNorm] = tc.knownBase ? clamp(tc.baseSeconds / 600, 0, 1.5) : 0;
    x[FEATURE_INDEX.plyNorm] = clamp(ply / 100, 0, 2);
    x[FEATURE_INDEX.phaseOpening] = phase === 'opening' ? 1 : 0;
    x[FEATURE_INDEX.phaseMiddlegame] = phase === 'middlegame' ? 1 : 0;
    x[FEATURE_INDEX.phaseEndgame] = phase === 'endgame' ? 1 : 0;
    x[FEATURE_INDEX.evalBeforeNorm] = clamp(evalBefore / 500, -2, 2);
    x[FEATURE_INDEX.materialBeforeNorm] = clamp(materialBefore / 1000, -1.2, 1.2);
    x[FEATURE_INDEX.timeLeftFraction] = timeLeftFraction;
    x[FEATURE_INDEX.timeSpentFraction] = timeSpentFraction;
    x[FEATURE_INDEX.isTimePressure] = isTimePressure;
    x[FEATURE_INDEX.hasClock] = hasClock;
    x[FEATURE_INDEX.inCheckBefore] = inCheckBefore;
    x[FEATURE_INDEX.threatAgainstMoverNorm] = clamp(threatAgainstMover / 1000, 0, 1.5);
    x[FEATURE_INDEX.captureGainBeforeNorm] = clamp(captureGainBefore / 1000, 0, 1.5);
    x[FEATURE_INDEX.isCapture] = move.captured ? 1 : 0;
    x[FEATURE_INDEX.captureValueNorm] = clamp((move.captured ? PIECE_VALUES_CP[move.captured] : 0) / 1000, 0, 1);
    x[FEATURE_INDEX.isCheck] = isCheckAfter;
    x[FEATURE_INDEX.isCastle] = isCastle ? 1 : 0;
    x[FEATURE_INDEX.isPromotion] = move.promotion ? 1 : 0;
    x[FEATURE_INDEX.movedPieceValueNorm] = clamp(MOVED_PIECE_VALUES_CP[move.piece] / 1000, 0, 1);
    x[FEATURE_INDEX.isPawnMove] = type === 1 ? 1 : 0;

    // ---- Heuristic label evidence (uses the opponent's ACTUAL reply when available). ----
    const hangingAfterMove = threatGainCp(afterOwn, opponent);
    const materialAfterOwn = materialCp(afterOwn, mover) - materialCp(afterOwn, opponent);
    let materialDropOnReply = 0;
    let replySan = null;
    const nextRecord = moves[i + 1];
    if (nextRecord) {
      const reply = parseSanMove(afterOwn, nextRecord.san);
      if (reply) {
        const afterReply = applyMove(afterOwn, reply);
        const materialAfterReply = materialCp(afterReply, mover) - materialCp(afterReply, opponent);
        materialDropOnReply = materialAfterOwn - materialAfterReply;
        replySan = nextRecord.san;
      }
    }
    const tacticalLossCp = Math.max(hangingAfterMove, materialDropOnReply);

    const violations = [];
    if (phase === 'opening') {
      if (type === 5 && fullmove <= 5 && !move.captured) violations.push('queen-early');
      const prev = previousOwnMove[mover];
      if (prev && prev.to === move.from && prev.pieceType === type && type >= 1 && type <= 5 && !move.captured && fullmove <= 8) {
        violations.push('same-piece-twice');
      }
      if (type === 6 && !isCastle && fullmove <= 8) violations.push('king-early');
    }
    const evalAfterOwn = staticEvalCp(afterOwn, mover);
    const positionDeltaCp = evalBefore - evalAfterOwn;

    let labelName = 'none';
    if (tacticalLossCp >= 100) labelName = 'tactical';
    else if (phase === 'opening' && violations.length > 0) labelName = 'opening';
    else if (phase !== 'opening' && positionDeltaCp >= 20) labelName = 'positional';
    const label = CATEGORIES.indexOf(labelName);

    const meta = {
      rating: moverRating,
      opponentRating,
      timeControl: headers.TimeControl ?? null,
      tcClass: tc.tcClass,
      baseSeconds: tc.knownBase ? tc.baseSeconds : null,
      phase,
      clockSeconds: clock,
    };

    rows.push({
      id: `real:${gameId}:${ply}`,
      gameId,
      ply,
      moveNumber: fullmove,
      mover: mover === 0 ? 'white' : 'black',
      san: moveRecord.san,
      canonicalSan: moveToSan(state, move),
      uci: moveToUci(move),
      features: x,
      label,
      labelName,
      labelVersion: LABEL_VERSION,
      provenance: 'real-human-pgn',
      isSimulated: false,
      groupId: `real:${gameId}`,
      meta,
      evidence: {
        hangingAfterMoveCp: hangingAfterMove,
        materialDropOnReplyCp: materialDropOnReply,
        tacticalLossCp,
        positionDeltaCp,
        openingViolations: violations,
        replySan,
      },
      source: { file: sourceFile, gameIndex: game.index ?? null },
    });

    if (clock !== null) lastClock[mover] = clock;
    previousOwnMove[mover] = { pieceType: type, to: move.to };
    state = afterOwn;
  }

  return { rows, warnings, movesParsed: rows.length, totalMoves: moves.length };
}

// Helper used by the loader/predictor docs and tests: check that square attack logic
// works on a bare board (exported for completeness, not required by training).
export function isAttacked(stateOrBoard, square, byColor) {
  return isSquareAttacked(stateOrBoard.board || stateOrBoard, square, byColor);
}

export { fileOf, rankOf };
