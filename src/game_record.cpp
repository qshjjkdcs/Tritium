#include "game_record.h"

#include "movegen.h"
#include "position.h"

#include <cmath>

namespace Tritium {

int recordOpponentGame(OpponentProfile& profile, const std::string& startFen,
                       Color opponentColor, const std::vector<std::string>& moves) {
  Position pos;
  if (!tryLoadFen(pos, startFen)) return -1;

  OpponentProfile pending;
  int weaknesses = 0;
  for (const auto& uci : moves) {
    // isLegal assumes a generated move. Preserve special flags such as en passant.
    MoveList candidates;
    getStageMoves(pos, ADD_ALL_MOVES, &candidates);
    Move m = MOVE_NONE;
    for (int i = 0; i < candidates.size(); ++i) {
      const Move candidate = candidates[i].move;
      if (moveToUci(candidate) == uci && pos.isLegal(candidate)) {
        m = candidate;
        break;
      }
    }
    if (m == MOVE_NONE) return -1;
    if (pos.sideToMove == opponentColor)
      if (recordOpponentMove(pending, pos, m))
        weaknesses++;

    DirtyPieces dp;
    pos.doMove(m, dp);
  }
  profile.moves.insert(profile.moves.end(), pending.moves.begin(), pending.moves.end());
  profile.weaknesses.insert(profile.weaknesses.end(), pending.weaknesses.begin(), pending.weaknesses.end());
  profile.games++;
  return weaknesses;
}

PredictionMetrics evaluatePredictor(const ResponsePredictor& predictor,
                                    const OpponentProfile& profile,
                                    const std::vector<RecordedMove>& observed) {
  PredictionMetrics metrics;
  for (const auto& o : observed) {
    Position pos;
    if (!tryLoadFen(pos, o.fen)) {
      ++metrics.invalidPositions;
      continue;
    }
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
