#pragma once

#include "opponent.h"

#include <string>
#include <vector>

struct Position;

namespace Tritium {

// A predicted opponent response and its probability.
struct PredictedMove {
  std::string uci;
  double probability = 0.0;
};

struct ResponsePrediction {
  std::vector<PredictedMove> moves; // sorted by descending probability
  int observations = 0;             // recorded opponent moves at this position

  // Most probable move, or nullptr when there is no prediction.
  const PredictedMove* best() const { return moves.empty() ? nullptr : &moves.front(); }
};

// Response prediction from an opponent's recorded move history.
//
// Uses Laplace (add-alpha) smoothing over the legal moves of the position:
//
//   P(move) = (count(move) + alpha) / (observations + alpha * legalMoves)
//
// so every legal move has non-zero probability and the distribution sums to 1.
// A position with no recorded observations yields an empty prediction (no
// fabricated prediction).
class ResponsePredictor {
public:
  // Non-positive or non-finite smoothing falls back to 0.5.
  // Temperature scales probabilities: p ~ p^T normalised (T>1 sharpens,
  // T<1 flattens); non-positive or non-finite falls back to 1.0.
  // Default 1.1 is the calibrated value (best ECE/logLoss on real human
  // samples, see EVIDENCE_LOG.md); 1.0 gives the uncalibrated distribution.
  explicit ResponsePredictor(double laplaceAlpha = 0.5, double temperature = 1.1);

  ResponsePrediction predict(const OpponentProfile& profile, const Position& pos) const;

private:
  double alpha_;
  double temperature_;
};

} // namespace Tritium
