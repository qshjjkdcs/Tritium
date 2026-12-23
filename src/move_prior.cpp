#include "move_prior.h"

#include "movegen.h"
#include "position.h"

#include <algorithm>

namespace Tritium {

std::vector<MovePriorEntry> HeuristicMovePrior::prior(Position& pos) const {
  MoveList moves;
  getStageMoves(pos, ADD_ALL_MOVES, &moves);

  std::vector<MovePriorEntry> out;
  for (int i = 0; i < moves.size(); ++i) {
    const Move m = moves[i].move;
    if (!pos.isLegal(m))
      continue; // a prior never bypasses the legal move generator

    double w = 1.0; // base weight for quiet moves
    const PieceType captured = pos.capturedType(m);
    if (captured != NO_PIECE_TYPE)
      w += double(PIECE_VALUE[captured]) / 100.0;

    if (move_type(m) == MT_PROMOTION) {
      const PieceType pt = promo_type(m);
      const int promo = (pt == KNIGHT) ? 320 : (pt == BISHOP) ? 330
                      : (pt == ROOK) ? 500 : 900;
      w += double(promo) / 100.0;
    }
    out.push_back(MovePriorEntry{m, w});
  }

  double total = 0.0;
  for (const auto& e : out)
    total += e.prior;
  if (total > 0.0)
    for (auto& e : out)
      e.prior /= total;

  std::sort(out.begin(), out.end(), [](const MovePriorEntry& a, const MovePriorEntry& b) {
    if (a.prior != b.prior)
      return a.prior > b.prior;
    return a.move < b.move;
  });

  return out;
}

} // namespace Tritium
