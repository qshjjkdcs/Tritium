#pragma once

#include "movegen.h"
#include "position.h"

#include <vector>

namespace Tritium {

struct RootCandidates {
  struct Entry { Move move; Score score; };
  Entry best{MOVE_NONE, -SCORE_INFINITE};
  std::vector<Entry> legal;

  // Both offline rankers must validate moves before deriving the objective best.
  template<class Candidate>
  RootCandidates(const Position& root, const std::vector<Candidate>& input,
                 Score Candidate::*scoreField) {
    if (input.empty()) return;
    MoveList generated;
    getStageMoves(root, ADD_ALL_MOVES, &generated);
    for (const auto& c : input) {
      const Score score = c.*scoreField;
      if (score <= -SCORE_INFINITE || score >= SCORE_INFINITE) continue;
      for (int i = 0; i < generated.size(); ++i) {
        if (generated[i].move != c.move || !root.isLegal(c.move)) continue;
        legal.push_back({c.move, score});
        if (score > best.score) best = legal.back();
        break;
      }
    }
  }

  bool canAdapt() const {
    return best.score > SCORE_TB_LOSS_IN_MAX_PLY && best.score < SCORE_TB_WIN_IN_MAX_PLY;
  }

  bool withinMargin(Score score, Score margin) const {
    return canAdapt() && score > SCORE_TB_LOSS_IN_MAX_PLY && best.score - score <= margin;
  }
};

} // namespace Tritium
