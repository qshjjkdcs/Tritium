#pragma once

#include "opponent.h"
#include "types.h"

#include <string>
#include <vector>

struct Position;

namespace Tritium {

// A root candidate move and its objective (conventional search) score.
struct StrategyCandidate {
  Move move;
  Score objective; // higher is better for us
};

struct StrategyChoice {
  Move move = MOVE_NONE;
  Score objective = 0;
  double practicalValue = 0.0; // mean remembered outcome of the chosen line
  bool adapted = false;        // chosen move has a lower objective score than the best

  // First legal maximum in input order. Cost uses the input score units.
  Move baseline = MOVE_NONE;
  Score objectiveCost = 0;
  bool changedMove() const { return baseline != MOVE_NONE && move != baseline; }
};

// Opponent-specific adaptive candidate ranking within a safety margin.
//
// Ignore illegal and unscored candidates. Preserve forced results.
// Among the candidates objectively within `marginCp` of the best score,
// prefer the move with the best expected practical value taken from the
// opponent's strategy memory (the mean outcome of the same move in the same
// position). Falls back to the best objective move when no memory matches.
class AdaptiveStrategy {
public:
  explicit AdaptiveStrategy(Score marginCp = 30, double outcomeWeightCp = 50.0);

  StrategyChoice choose(const Position& root, const std::vector<StrategyCandidate>& candidates,
                        const OpponentProfile& profile) const;

private:
  Score margin_;
  double weight_;
};

// Record a normalized outcome in [-1, 1] (e.g. +1 win / 0 draw / -1 loss) for `move` played from
// `fen` against the opponent into the profile's strategy memory.
void recordStrategy(OpponentProfile& profile, const std::string& fen, Move move, double outcome);

} // namespace Tritium
