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
  // SEE loss in centipawns: find the largest threshold t (<= 0) with
  // seeGe(move, t) true; the loss is -t. (Previously a coarse lower bound
  // from five fixed thresholds.)
  if (!before.seeGe(move, -2000)) {
    out.seeLossCp = 2000;
  } else {
    int lo = -2000, hi = 0; // P(lo) true, P(hi=0) false (checked above)
    while (lo < hi) {
      const int mid = lo + (hi - lo + 1) / 2;
      if (before.seeGe(move, mid)) lo = mid; else hi = mid - 1;
    }
    out.seeLossCp = -lo;
  }
  if (out.seeLossCp < minLossCp_)
    return false;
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
