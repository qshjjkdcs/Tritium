#include "prediction.h"

#include "position.h"

#include <algorithm>
#include <map>

namespace Tritium {

ResponsePrediction ResponsePredictor::predict(const OpponentProfile& profile,
                                              const Position& pos) const {
  ResponsePrediction result;
  const std::string fen = pos.toFenString();

  std::map<std::string, int> freq;
  for (const auto& m : profile.moves) {
    if (m.fen == fen)
      freq[m.uci]++;
  }
  if (freq.empty())
    return result;

  for (const auto& kv : freq)
    result.observations += kv.second;

  result.moves.reserve(freq.size());
  for (const auto& kv : freq)
    result.moves.push_back(PredictedMove{kv.first, double(kv.second) / double(result.observations)});

  std::sort(result.moves.begin(), result.moves.end(),
            [](const PredictedMove& a, const PredictedMove& b) {
              if (a.probability != b.probability)
                return a.probability > b.probability;
              return a.uci < b.uci;
            });
  return result;
}

} // namespace Tritium
