import { Chess } from 'chess.js';

export function openingFor(openings, index, seed) {
  if (!openings.length) throw new Error('empty opening list');
  const offset = ((seed - 1) % openings.length + openings.length) % openings.length;
  return openings[(offset + Math.floor(index / 2)) % openings.length];
}

function apply(board, uci) {
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci))
    throw new Error('Expected legal UCI move, got ' + uci);
  const played = board.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  if (played.lan !== uci) throw new Error('Invalid promotion suffix in ' + uci);
}

function terminal(board) {
  if (board.isCheckmate())
    return { result: board.turn() === 'w' ? '0-1' : '1-0', reason: 'checkmate' };
  if (board.isStalemate()) return { result: '1/2-1/2', reason: 'stalemate' };
  if (board.isInsufficientMaterial()) return { result: '1/2-1/2', reason: 'material' };
  // Match policy claims eligible draws immediately.
  if (board.isThreefoldRepetition()) return { result: '1/2-1/2', reason: 'repetition' };
  if (board.isDrawByFiftyMoves()) return { result: '1/2-1/2', reason: 'fifty-move' };
  return null;
}

function parseOpening(opening) {
  const fields = opening.trim().split(/\s+/);
  const start = fields.shift();
  if (start !== 'fen' && start !== 'startpos') throw new Error('Expected startpos or fen');
  if (start === 'fen' && fields.length < 6) throw new Error('Incomplete FEN');
  const fen = start === 'fen' ? fields.splice(0, 6).join(' ') : undefined;
  const board = new Chess(fen);
  const base = fen ? 'fen ' + fen : 'startpos';
  if (fields.length && (fields.shift() !== 'moves' || !fields.length))
    throw new Error('Invalid opening moves');
  for (const move of fields) {
    if (terminal(board)) throw new Error('Opening continues past game end');
    apply(board, move);
  }

  return { board, base, fields };
}

// Conservative grouping only. Never use this clock-free key for adjudication.
export function openingRoot(opening) {
  const { board } = parseOpening(opening);
  if (terminal(board)) throw new Error('terminal opening');
  return board.fen().split(' ').slice(0, 4).join(' ');
}

export async function playLine(opening, maxPlies, requestMove) {
  const { board, base, fields } = parseOpening(opening);
  const moves = [];
  for (;;) {
    const end = terminal(board);
    if (end || moves.length >= maxPlies) {
      const outcome = end ?? { result: '1/2-1/2', reason: 'ply-limit' };
      return { ...outcome, plies: moves.length, moves };
    }
    const history = fields.concat(moves);
    const position = base + (history.length ? ' moves ' + history.join(' ') : '');
    const move = await requestMove(board.turn(), position);
    apply(board, move);
    moves.push(move);
  }
}
