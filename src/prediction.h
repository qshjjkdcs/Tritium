#pragma once

#include "opponent.h"

#include <string>
#include <vector>

struct Position;

namespace Tritium {

// A predicted opponent response and its (frequency-based) probability.
struct PredictedMove {
  std::string uci;
  double probability = 0.0;
};

// Result of a response prediction. `observations` is the number of recorded
// opponent moves at this exact position: a small number means low confidence.
struct ResponsePrediction {
  std::vector<PredictedMove> moves; // sorted by descending probability
  int observations = 0;
};

// Response prediction from an opponent's recorded move history.
//
// v1 is deliberately simple and reproducible: for the given position it
// counts how often the opponent has played each move in exactly that
// position (FEN), returning a probability distribution sorted by descending
// probability. An unseen position yields an empty distribution (no
// prediction, never a fabricated one).
class ResponsePredictor {
public:
  ResponsePrediction predict(const OpponentProfile& profile, const Position& pos) const;
};

} // namespace Tritium
