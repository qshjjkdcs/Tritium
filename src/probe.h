#pragma once

#include "opponent.h"
#include "types.h"

#include <string>
#include <vector>

struct Position;

namespace Tritium {

// A root candidate move and its objective (conventional search) score.
struct ProbeCandidate {
  Move move;
  Score score; // higher is better for us
};

struct ProbeChoice {
  Move move = MOVE_NONE;
  double probeValue = 0.0;
  bool isProbe = false;

  // First legal maximum in input order. Cost uses the input score units.
  Move baseline = MOVE_NONE;
  Score objectiveCost = 0;
  bool changedMove() const { return baseline != MOVE_NONE && move != baseline; }
};

// Chooses a "safe probe": among candidates objectively within marginCp of the
// best score, selects the move leading to a position where the opponent has a
// recorded weakness (probe value = number of matching weakness records).
// Ignore illegal moves and unset or infinite scores. Return MOVE_NONE if none remain.
// Preserve the objective best for forced results. Only compare ordinary scores
// within the centipawn margin. Without a match, keep the objective best.
class ActiveProber {
public:
  explicit ActiveProber(Score marginCp = 30);

  ProbeChoice select(const Position& root, const std::vector<ProbeCandidate>& candidates,
                     const OpponentProfile& profile) const;

private:
  Score margin_;
};

// Position identity ignoring the halfmove/fullmove counters (first 4 FEN fields).
std::string positionKey(const std::string& fen);

} // namespace Tritium
