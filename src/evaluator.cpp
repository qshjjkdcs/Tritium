#include "evaluator.h"

#include "nnue.h"
#include "position.h"

#include <algorithm>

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

} // namespace Tritium

