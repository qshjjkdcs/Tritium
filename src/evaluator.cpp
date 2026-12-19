#include "evaluator.h"

#include "nnue.h"
#include "position.h"

#include <algorithm>
#include <cmath>

namespace Tritium {

Score NnueEvaluator::evaluate(Position& pos) {
  // Build a full accumulator; intended for non-search callers (tests, tools,
  // and the future modular-evaluator path). Search keeps its incremental path.
  NNUE::Accumulator acc;
  acc.refresh(pos, WHITE);
  acc.refresh(pos, BLACK);

  Score score = NNUE::evaluate(pos, acc); // side-to-move perspective

  // Phase scaling, matching src/evaluate.cpp (no contempt, no root-side flip).
  const int phase = 2 * BitCount(pos.pieces(PAWN))
                  + 3 * BitCount(pos.pieces(KNIGHT))
                  + 3 * BitCount(pos.pieces(BISHOP))
                  + 5 * BitCount(pos.pieces(ROOK))
                  + 12 * BitCount(pos.pieces(QUEEN));

  score = score * (230 + phase) / 330;

  // Never mix with guaranteed tablebase win/loss scores.
  score = std::clamp(score, SCORE_TB_LOSS_IN_MAX_PLY + 1, SCORE_TB_WIN_IN_MAX_PLY - 1);

  return pos.sideToMove == WHITE ? score : -score;
}

WdlEstimate wdlFromScore(Score whiteCp) {
  const double cp = double(whiteCp);
  const double k = 1.0 / 300.0;
  const double t = 300.0 * std::log(3.0); // -> draw == 0.5 at cp == 0
  double w = 1.0 / (1.0 + std::exp(-k * (cp - t)));
  double l = 1.0 / (1.0 + std::exp(k * (cp + t)));
  double d = 1.0 - w - l;
  if (d < 0.0)
    d = 0.0;
  const double sum = w + d + l;
  return WdlEstimate{w / sum, d / sum, l / sum};
}

Score MaterialEvaluator::evaluate(Position& pos) {
  Score s = 0;
  for (Square sq = SQ_A1; sq <= SQ_H8; ++sq) {
    const Piece pc = pos.board[sq];
    if (pc == NO_PIECE)
      continue;
    const int v = PIECE_VALUE[pc];
    if (piece_color(pc) == WHITE)
      s += Score(v);
    else
      s -= Score(v);
  }
  return s;
}

} // namespace Tritium
