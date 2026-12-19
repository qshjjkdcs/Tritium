#include "weakness.h"

#include "move.h"
#include "opponent.h"
#include "position.h"

namespace Tritium {

bool WeaknessDetector::analyze(const Position& before, Move move, Weakness& out) const {
  // SEE is only defined for normal moves (not castling / en passant).
  if (move_type(move) != MT_NORMAL)
    return false;

  // Only captures can be a simple SEE-based tactical mistake.
  if (before.board[move_to(move)] == NO_PIECE)
    return false;

  // seeGe(move, 0) is true iff the exchange does not lose material for the
  // side to move.
  if (before.seeGe(move, 0))
    return false;

  out.fen = before.toFenString();
  out.move = move;
  out.category = WeaknessCategory::TacticalBlunder;
  // Lower bound of the material loss: the largest step S for which
  // SEE < -S still holds.
  int loss = 0;
  for (int s : {100, 300, 500, 900, 1200})
    if (!before.seeGe(move, -s))
      loss = s;
  out.seeLossCp = loss;
  return true;
}

bool analyzeAndRecord(OpponentProfile& profile, const Position& before, Move move) {
  WeaknessDetector detector;
  Weakness w;
  if (!detector.analyze(before, move, w))
    return false;
  profile.weaknesses.push_back(w);
  return true;
}

bool recordOpponentMove(OpponentProfile& profile, const Position& before, Move move) {
  RecordedMove rm;
  rm.uci = moveToUci(move);
  rm.fen = before.toFenString();
  profile.moves.push_back(rm);
  return analyzeAndRecord(profile, before, move);
}

} // namespace Tritium
