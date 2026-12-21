// Minimal dependency-free chess rules used by the Deuterium dataset builder:
// FEN parsing, legal move generation (castling, en passant, promotion), apply-move and SAN.
// Board is a 0x88 mailbox. Pieces: 0 empty; white P,N,B,R,Q,K = 1..6; black = 9..14.
// It is deliberately small (no draw/repetition adjudication) - only enough to import PGNs
// and compute the heuristic features/labels honestly inside Node built-ins.

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const PIECE_FROM_CHAR = {
  P: 1, N: 2, B: 3, R: 4, Q: 5, K: 6,
  p: 9, n: 10, b: 11, r: 12, q: 13, k: 14,
};
const CHAR_FROM_PIECE = ['', 'P', 'N', 'B', 'R', 'Q', 'K', '', '', 'p', 'n', 'b', 'r', 'q', 'k'];
const TYPE_FROM_LETTER = { P: 1, N: 2, B: 3, R: 4, Q: 5, K: 6 };

const KNIGHT_OFFSETS = [33, 31, 18, 14, -33, -31, -18, -14];
const KING_OFFSETS = [16, -16, 1, -1, 17, 15, -15, -17];
const BISHOP_DIRS = [17, 15, -15, -17];
const ROOK_DIRS = [16, -16, 1, -1];
const PROMO_TYPES = [5, 4, 3, 2]; // Q, R, B, N

const FILES = 'abcdefgh';
export const START_SQUARE = { a1: 0, e1: 4, f1: 5, g1: 6, h1: 7, a8: 112, b8: 113, c8: 114, d8: 115, e8: 116, f8: 117, g8: 118, h8: 119 };

export const sq = (file, rank) => rank * 16 + file;
export const fileOf = (square) => square & 7;
export const rankOf = (square) => square >> 4;
export const onBoard = (square) => (square & 0x88) === 0;
export const squareName = (square) => FILES[fileOf(square)] + (rankOf(square) + 1);
export const pieceType = (piece) => piece & 7;
export const pieceColor = (piece) => piece >> 3;
export const movePieceValue = (piece) => ({ 1: 100, 2: 320, 3: 330, 4: 500, 5: 900, 6: 1000 }[piece & 7 ] ?? 0);
const sameSide = (a, b) => a !== 0 && pieceColor(a) === pieceColor(b);

export function parseFen(fen) {
  const parts = String(fen).trim().split(/\s+/);
  if (parts.length < 4) throw new Error('invalid FEN: too few fields');
  const board = new Array(128).fill(0);
  const rows = parts[0].split('/');
  if (rows.length !== 8) throw new Error('invalid FEN: board must have 8 ranks');
  for (let r = 0; r < 8; r++) {
    const rank = 7 - r;
    let file = 0;
    for (const ch of rows[r]) {
      if (ch >= '1' && ch <= '8') {
        file += Number(ch);
      } else if (PIECE_FROM_CHAR[ch] !== undefined) {
        if (file > 7) throw new Error('invalid FEN: rank overflow');
        board[sq(file, rank)] = PIECE_FROM_CHAR[ch];
        file++;
      } else {
        throw new Error(`invalid FEN character: ${ch}`);
      }
    }
    if (file !== 8) throw new Error('invalid FEN: rank width must be 8');
  }
  const turn = parts[1] === 'w' ? 0 : parts[1] === 'b' ? 1 : (() => { throw new Error('invalid FEN: side to move'); })();
  const castling = { K: false, Q: false, k: false, q: false };
  if (parts[2] !== '-') {
    for (const ch of parts[2]) {
      if (!(ch in castling)) throw new Error('invalid FEN: castling rights');
      castling[ch] = true;
    }
  }
  let ep = -1;
  if (parts[3] !== '-') {
    if (!/^[a-h][36]$/.test(parts[3])) throw new Error('invalid FEN: en passant square');
    ep = sq(FILES.indexOf(parts[3][0]), Number(parts[3][1]) - 1);
  }
  const halfmove = parts[4] !== undefined ? Number(parts[4]) : 0;
  const fullmove = parts[5] !== undefined ? Number(parts[5]) : 1;
  if (!Number.isInteger(halfmove) || halfmove < 0 || !Number.isInteger(fullmove) || fullmove < 1) {
    throw new Error('invalid FEN: move counters');
  }
  return { board, turn, castling, ep, halfmove, fullmove };
}

export function initialState() {
  return parseFen(START_FEN);
}

export function toFen(state) {
  const rows = [];
  for (let rank = 7; rank >= 0; rank--) {
    let row = '';
    let empty = 0;
    for (let file = 0; file < 8; file++) {
      const p = state.board[sq(file, rank)];
      if (p === 0) empty++;
      else {
        if (empty) { row += empty; empty = 0; }
        row += CHAR_FROM_PIECE[p];
      }
    }
    if (empty) row += empty;
    rows.push(row);
  }
  const rights = ['K', 'Q', 'k', 'q'].filter((k) => state.castling[k]).join('') || '-';
  return `${rows.join('/')} ${state.turn === 0 ? 'w' : 'b'} ${rights} ${state.ep >= 0 ? squareName(state.ep) : '-'} ${state.halfmove} ${state.fullmove}`;
}

export function findKing(board, color) {
  const king = (color << 3) | 6;
  for (let rank = 0; rank < 8; rank++) {
    for (let file = 0; file < 8; file++) {
      const s = sq(file, rank);
      if (board[s] === king) return s;
    }
  }
  return -1;
}

// Is `square` attacked by any piece of `byColor` on this board?
export function isSquareAttacked(board, square, byColor) {
  // Pawns: a white pawn attacks upward (+15/+17), so an attacker is below the square.
  const pawn = (byColor << 3) | 1;
  const pawnDirs = byColor === 0 ? [-15, -17] : [15, 17];
  for (const d of pawnDirs) {
    const from = square + d;
    if (onBoard(from) && board[from] === pawn) return true;
  }
  const knight = (byColor << 3) | 2;
  for (const d of KNIGHT_OFFSETS) {
    const t = square + d;
    if (onBoard(t) && board[t] === knight) return true;
  }
  const king = (byColor << 3) | 6;
  for (const d of KING_OFFSETS) {
    const t = square + d;
    if (onBoard(t) && board[t] === king) return true;
  }
  const bishop = (byColor << 3) | 3;
  const rook = (byColor << 3) | 4;
  const queen = (byColor << 3) | 5;
  for (const d of BISHOP_DIRS) {
    let t = square + d;
    while (onBoard(t)) {
      const p = board[t];
      if (p !== 0) {
        if (p === bishop || p === queen) return true;
        break;
      }
      t += d;
    }
  }
  for (const d of ROOK_DIRS) {
    let t = square + d;
    while (onBoard(t)) {
      const p = board[t];
      if (p !== 0) {
        if (p === rook || p === queen) return true;
        break;
      }
      t += d;
    }
  }
  return false;
}

export function inCheck(state, color = state.turn) {
  const king = findKing(state.board, color);
  return king >= 0 && isSquareAttacked(state.board, king, color ^ 1);
}

function pushPawnMove(moves, from, to, piece, captured, extraFlags) {
  const flags = (captured ? 'c' : '') + (extraFlags || '');
  const promoRank = pieceColor(piece) === 0 ? 7 : 0;
  if (rankOf(to) === promoRank) {
    for (const promo of PROMO_TYPES) {
      moves.push({ from, to, piece, captured: captured || 0, promotion: promo, flags: flags + 'p' });
    }
  } else {
    moves.push({ from, to, piece, captured: captured || 0, promotion: 0, flags });
  }
}

function pushQuietOrCapture(moves, from, to, piece, captured) {
  moves.push({ from, to, piece, captured: captured || 0, promotion: 0, flags: captured ? 'c' : '' });
}

export function generatePseudoMoves(state) {
  const { board, turn, castling, ep } = state;
  const moves = [];
  for (let rank = 0; rank < 8; rank++) {
    for (let file = 0; file < 8; file++) {
      const from = sq(file, rank);
      const piece = board[from];
      if (piece === 0 || pieceColor(piece) !== turn) continue;
      const type = pieceType(piece);
      if (type === 1) {
        const dir = turn === 0 ? 16 : -16;
        const startRank = turn === 0 ? 1 : 6;
        const one = from + dir;
        if (onBoard(one) && board[one] === 0) {
          pushPawnMove(moves, from, one, piece, 0, '');
          const two = one + dir;
          if (rank === startRank && board[two] === 0) pushPawnMove(moves, from, two, piece, 0, 'd');
        }
        for (const df of [-1, 1]) {
          const to = from + dir + df;
          if (!onBoard(to)) continue;
          const target = board[to];
          if (target !== 0 && !sameSide(piece, target)) {
            pushPawnMove(moves, from, to, piece, target, '');
          } else if (target === 0 && to === ep) {
            const capturedPawn = board[to - dir];
            const enemyPawn = ((turn ^ 1) << 3) | 1;
            if (capturedPawn === enemyPawn) pushPawnMove(moves, from, to, piece, capturedPawn, 'e');
          }
        }
      } else if (type === 2) {
        for (const d of KNIGHT_OFFSETS) {
          const to = from + d;
          if (!onBoard(to)) continue;
          const target = board[to];
          if (target === 0 || !sameSide(piece, target)) pushQuietOrCapture(moves, from, to, piece, target);
        }
      } else if (type === 6) {
        for (const d of KING_OFFSETS) {
          const to = from + d;
          if (!onBoard(to)) continue;
          const target = board[to];
          if (target === 0 || !sameSide(piece, target)) pushQuietOrCapture(moves, from, to, piece, target);
        }
        if (turn === 0 && from === 4) {
          const enemy = 1;
          if (castling.K && board[5] === 0 && board[6] === 0 &&
              !isSquareAttacked(board, 4, enemy) && !isSquareAttacked(board, 5, enemy) && !isSquareAttacked(board, 6, enemy)) {
            moves.push({ from: 4, to: 6, piece, captured: 0, promotion: 0, flags: 'k' });
          }
          if (castling.Q && board[3] === 0 && board[2] === 0 && board[1] === 0 &&
              !isSquareAttacked(board, 4, enemy) && !isSquareAttacked(board, 3, enemy) && !isSquareAttacked(board, 2, enemy)) {
            moves.push({ from: 4, to: 2, piece, captured: 0, promotion: 0, flags: 'q' });
          }
        } else if (turn === 1 && from === 116) {
          const enemy = 0;
          if (castling.k && board[117] === 0 && board[118] === 0 &&
              !isSquareAttacked(board, 116, enemy) && !isSquareAttacked(board, 117, enemy) && !isSquareAttacked(board, 118, enemy)) {
            moves.push({ from: 116, to: 118, piece, captured: 0, promotion: 0, flags: 'k' });
          }
          if (castling.q && board[115] === 0 && board[114] === 0 && board[113] === 0 &&
              !isSquareAttacked(board, 116, enemy) && !isSquareAttacked(board, 115, enemy) && !isSquareAttacked(board, 114, enemy)) {
            moves.push({ from: 116, to: 114, piece, captured: 0, promotion: 0, flags: 'q' });
          }
        }
      } else {
        const dirs = type === 3 ? BISHOP_DIRS : type === 4 ? ROOK_DIRS : BISHOP_DIRS.concat(ROOK_DIRS);
        for (const d of dirs) {
          let to = from + d;
          while (onBoard(to)) {
            const target = board[to];
            if (target === 0) {
              moves.push({ from, to, piece, captured: 0, promotion: 0, flags: '' });
            } else {
              if (!sameSide(piece, target)) pushQuietOrCapture(moves, from, to, piece, target);
              break;
            }
            to += d;
          }
        }
      }
    }
  }
  return moves;
}

// Apply a (pseudo-legal) move and return a new state; does not check king safety.
export function applyMove(state, move) {
  const board = state.board.slice();
  const piece = move.piece;
  const color = pieceColor(piece);
  const type = pieceType(piece);
  const flags = move.flags;

  board[move.from] = 0;
  if (flags.includes('e')) board[move.to + (color === 0 ? -16 : 16)] = 0;
  if (flags.includes('k')) {
    if (color === 0) { board[7] = 0; board[5] = (color << 3) | 4; }
    else { board[119] = 0; board[117] = (color << 3) | 4; }
  }
  if (flags.includes('q')) {
    if (color === 0) { board[0] = 0; board[3] = (color << 3) | 4; }
    else { board[112] = 0; board[115] = (color << 3) | 4; }
  }
  board[move.to] = move.promotion ? ((color << 3) | move.promotion) : piece;

  const castling = { ...state.castling };
  if (type === 6) {
    if (color === 0) { castling.K = false; castling.Q = false; }
    else { castling.k = false; castling.q = false; }
  }
  if (move.from === 7 || move.to === 7) castling.K = false;
  if (move.from === 0 || move.to === 0) castling.Q = false;
  if (move.from === 119 || move.to === 119) castling.k = false;
  if (move.from === 112 || move.to === 112) castling.q = false;

  let ep = -1;
  if (type === 1 && Math.abs(move.to - move.from) === 32) ep = move.from + (color === 0 ? 16 : -16);

  return {
    board,
    turn: state.turn ^ 1,
    castling,
    ep,
    halfmove: type === 1 || move.captured ? 0 : state.halfmove + 1,
    fullmove: state.fullmove + (state.turn === 1 ? 1 : 0),
  };
}

export function generateLegalMoves(state) {
  const legal = [];
  for (const move of generatePseudoMoves(state)) {
    const next = applyMove(state, move);
    if (!inCheck(next, state.turn)) legal.push(move);
  }
  return legal;
}

export function moveToUci(move) {
  return squareName(move.from) + squareName(move.to) + (move.promotion ? 'nbrq'[move.promotion - 2] : '');
}

export function isCastleMove(move) {
  return move.flags.includes('k') || move.flags.includes('q');
}

// Canonical SAN (used for tests, dataset san output and debugging).
export function moveToSan(state, move) {
  const type = pieceType(move.piece);
  let out;
  if (move.flags.includes('k')) out = 'O-O';
  else if (move.flags.includes('q')) out = 'O-O-O';
  else if (type === 1) {
    out = move.captured ? `${FILES[fileOf(move.from)]}x${squareName(move.to)}` : squareName(move.to);
    if (move.promotion) out += `=${CHAR_FROM_PIECE[move.promotion]}`;
  } else {
    const letter = CHAR_FROM_PIECE[type];
    let disambig = '';
    const candidates = generateLegalMoves(state).filter((m) => m.to === move.to && pieceType(m.piece) === type && m.from !== move.from);
    if (candidates.length > 0) {
      const sameFile = candidates.some((m) => fileOf(m.from) === fileOf(move.from));
      const sameRank = candidates.some((m) => rankOf(m.from) === rankOf(move.from));
      if (!sameFile) disambig = FILES[fileOf(move.from)];
      else if (!sameRank) disambig = String(rankOf(move.from) + 1);
      else disambig = FILES[fileOf(move.from)] + (rankOf(move.from) + 1);
    }
    out = `${letter}${disambig}${move.captured ? 'x' : ''}${squareName(move.to)}`;
    if (move.promotion) out += `=${CHAR_FROM_PIECE[move.promotion]}`;
  }
  const next = applyMove(state, move);
  if (inCheck(next, next.turn)) out += generateLegalMoves(next).length === 0 ? '#' : '+';
  return out;
}

// Parse one SAN token against the legal moves of `state`. Returns the move or null.
export function parseSanMove(state, san) {
  if (typeof san !== 'string') return null;
  let t = san.trim().replace(/\s+/g, '').replace(/[!?]+/g, '').replace(/e\.p\.?$/i, '').replace(/[+#]+$/g, '').replace(/0/g, 'O');
  if (!t) return null;
  const legal = generateLegalMoves(state);
  if (t === 'O-O' || t === 'O-O-O') {
    const flag = t === 'O-O' ? 'k' : 'q';
    return legal.find((m) => m.flags.includes(flag)) || null;
  }
  // Case-sensitive: 'B' is a bishop while 'b' is a file (e.g. bxa6 is a pawn capture).
  // Accept lowercase promotion letters (non-standard but seen in the wild).
  t = t.replace(/=([qrbn])$/, (_, c) => '=' + c.toUpperCase());
  const match = /^([KQRBN])?([a-h])?([1-8])?(x)?([a-h][1-8])(?:=?([QRBN]))?$/.exec(t);
  if (!match) return null;
  const type = match[1] ? TYPE_FROM_LETTER[match[1]] : 1;
  const fromFile = match[2] ? match[2].charCodeAt(0) - 97 : -1;
  const fromRank = match[3] ? Number(match[3]) - 1 : -1;
  const to = sq(match[5].charCodeAt(0) - 97, Number(match[5][1]) - 1);
  const promo = match[6] ? TYPE_FROM_LETTER[match[6]] : 0;
  return legal.find((m) => pieceType(m.piece) === type && m.to === to &&
    (fromFile < 0 || fileOf(m.from) === fromFile) &&
    (fromRank < 0 || rankOf(m.from) === fromRank) &&
    (m.promotion || 0) === promo) || null;
}

export function isCheckmate(state) {
  return inCheck(state) && generateLegalMoves(state).length === 0;
}

export function isStalemate(state) {
  return !inCheck(state) && generateLegalMoves(state).length === 0;
}
