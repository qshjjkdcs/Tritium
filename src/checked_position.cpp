#include "position.h"

#include <sstream>

// Standard chess only. Validate the fields used by move generation, without
// attempting to prove that the position is reachable from the initial board.
bool tryLoadFen(Position& out, const std::string& fen) {
  if (!isValidFen(fen)) return false;

  // setToFen expects one space between fields. Supply default counters for
  // four/five-field positions and bound decimal accumulation before parsing.
  std::istringstream input(fen);
  std::string board, side, rights, ep, half = "0", full = "1";
  input >> board >> side >> rights >> ep;
  if (input >> half) input >> full;
  // Nine significant decimal digits fit even after conversion to plies.
  for (auto* clock : {&half, &full}) {
    const auto first = clock->find_first_not_of('0');
    if (first == std::string::npos) *clock = "0";
    else clock->erase(0, first);
    if (clock->size() > 9) return false;
  }
  Position pos;
  pos.setToFen(board + " " + side + " " + rights + " " + ep + " " + half + " " + full);

  if (pos.pieces(PAWN) & (Rank1BB | Rank8BB)) return false;
  for (Color color : {WHITE, BLACK}) {
    if (BitCount(pos.pieces(color)) > 16 || BitCount(pos.pieces(color, PAWN)) > 8)
      return false;
    for (auto right : {WHITE_OO, WHITE_OOO, BLACK_OO, BLACK_OOO}) {
      if (!(pos.castlingRightsOf(color) & right)) continue;
      const auto& data = CASTLING_DATA[right];
      if (pos.board[data.kingSrc] != makePiece(color, KING)
          || pos.board[data.rookSrc] != makePiece(color, ROOK)) return false;
    }
  }

  const Color us = pos.sideToMove;
  if (pos.attackersTo(pos.kingSquare(~us), us)) return false;

  // Check the supplied target even when no adjacent pawn can capture it.
  // setToFen normalizes such targets to SQ_NONE for hashing.
  if (ep != "-") {
    if (ep[1] != (us == WHITE ? '6' : '3') || pos.halfMoveClock != 0) return false;
    const Square target = makeSquare(File(ep[0] - 'a'), Rank(ep[1] - '1'));
    const int push = us == WHITE ? 8 : -8;
    if (pos.board[target] != NO_PIECE || pos.board[target + push] != NO_PIECE
        || pos.board[target - push] != makePiece(~us, PAWN)) return false;
  }

  out = pos;
  return true;
}
