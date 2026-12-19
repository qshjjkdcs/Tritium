#include "game_record.h"

#include "move.h"
#include "position.h"

#include <cmath>

namespace Tritium {

int recordOpponentGame(OpponentProfile& profile, const std::string& startFen,
                       Color opponentColor, const std::vector<std::string>& moves) {
  Position pos;
  pos.setToFen(startFen);

  int weaknesses = 0;
  for (const auto& uci : moves) {
    const Move m = uciToMove(uci);
    if (m == MOVE_NONE || !pos.isLegal(m))
      break;
    if (pos.sideToMove == opponentColor)
      if (recordOpponentMove(profile, pos, m))
        weaknesses++;

    DirtyPieces dp;
    pos.doMove(m, dp);
  }
  profile.games++;
  return weaknesses;
}

PredictionMetrics evaluatePredictor(const ResponsePredictor& predictor,
                                    const OpponentProfile& profile,
                                    const std::vector<RecordedMove>& observed) {
  PredictionMetrics metrics;
  for (const auto& o : observed) {
    Position pos;
    pos.setToFen(o.fen);
    const ResponsePrediction pred = predictor.predict(profile, pos);
    if (pred.moves.empty())
      continue;
    metrics.positions++;
    if (pred.best() && pred.best()->uci == o.uci)
      metrics.top1Hits++;

    double p = 0.0;
    for (const auto& pm : pred.moves)
      if (pm.uci == o.uci) {
        p = pm.probability;
        break;
      }
    metrics.logLoss += (p > 0.0) ? -std::log(p) : 30.0; // floor for non-legal/unseen
  }
  if (metrics.positions > 0)
    metrics.logLoss /= double(metrics.positions);
  return metrics;
}

} // namespace Tritium
