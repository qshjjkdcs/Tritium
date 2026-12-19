#pragma once

#include "opponent.h"
#include "prediction.h"

#include <string>
#include <vector>

struct Position;

namespace Tritium {

// Process a game given as UCI moves from `startFen`, recording the moves of
// `opponentColor` into `profile` (and running weakness analysis on them).
// An invalid starting position or illegal move returns -1 without changing
// the profile. Success increments profile.games and returns the weakness count.
int recordOpponentGame(OpponentProfile& profile, const std::string& startFen,
                       Color opponentColor, const std::vector<std::string>& moves);

// Prediction-quality metrics over observed opponent moves.
struct PredictionMetrics {
  int positions = 0;   // observed positions that produced a prediction
  int top1Hits = 0;    // cases where the most likely move was the observed move
  double logLoss = 0.0; // mean negative log-likelihood of the observed move
  int invalidPositions = 0; // malformed or inconsistent FEN, excluded from scores
};

// Score the predictor's move distributions against observed opponent moves
// (e.g. a held-out game). Each entry of `observed` is a position (FEN) plus
// the move the opponent actually played there.
PredictionMetrics evaluatePredictor(const ResponsePredictor& predictor,
                                    const OpponentProfile& profile,
                                    const std::vector<RecordedMove>& observed);

} // namespace Tritium
