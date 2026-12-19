#include "prediction.h"

#include "movegen.h"
#include "position.h"

#include <algorithm>
#include <map>

namespace Tritium {

ResponsePredictor::ResponsePredictor(double laplaceAlpha) : alpha_(laplaceAlpha) {}

ResponsePrediction ResponsePredictor::predict(const OpponentProfile& profile,
                                              const Position& pos) const {
  ResponsePrediction result;
  const std::string fen = pos.toFenString();

  std::map<std::string, int> freq;
  for (const auto& m : profile.moves) {
    if (m.fen == fen) {
      freq[m.uci]++;
      result.observations++;
    }
  }
  if (result.observations == 0)
    return result;

  MoveList all, legal;
  getStageMoves(pos, ADD_ALL_MOVES, &all);
  for (int i = 0; i < all.size(); ++i)
    if (pos.isLegal(all[i].move))
      legal.add(all[i].move);

  if (legal.size() == 0)
    return result;

  const double denom = double(result.observations) + alpha_ * double(legal.size());
  result.moves.reserve(legal.size());
  for (int i = 0; i < legal.size(); ++i) {
    const std::string uci = moveToUci(legal[i].move);
    const auto it = freq.find(uci);
    const int count = (it == freq.end()) ? 0 : it->second;
    result.moves.push_back(PredictedMove{uci, (double(count) + alpha_) / denom});
  }

  std::sort(result.moves.begin(), result.moves.end(),
            [](const PredictedMove& a, const PredictedMove& b) {
              if (a.probability != b.probability)
                return a.probability > b.probability;
              return a.uci < b.uci;
            });
  return result;
}

} // namespace Tritium
