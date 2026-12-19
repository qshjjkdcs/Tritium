#include "prediction.h"

#include "movegen.h"
#include "position.h"
#include "probe.h"

#include <algorithm>
#include <cmath>
#include <limits>
#include <map>

namespace Tritium {

ResponsePredictor::ResponsePredictor(double laplaceAlpha, double temperature)
  : alpha_(std::isfinite(laplaceAlpha) && laplaceAlpha > 0 ? laplaceAlpha : 0.5),
    temperature_(std::isfinite(temperature) && temperature > 0 ? temperature : 1.0) {}

ResponsePrediction ResponsePredictor::predict(const OpponentProfile& profile,
                                              const Position& pos) const {
  ResponsePrediction result;
  const std::string fen = positionKey(pos.toFenString());

  std::map<std::string, int> freq;
  for (const auto& m : profile.moves) {
    // The position key is a prefix of the full FEN (the counters follow).
    // Prefix comparison avoids parsing every recorded FEN on every prediction.
    if (m.fen.size() >= fen.size() && m.fen.compare(0, fen.size(), fen) == 0
        && (m.fen.size() == fen.size() || m.fen[fen.size()] == ' ')) {
      freq[m.uci]++;
    }
  }
  if (freq.empty())
    return result;

  MoveList all, legal;
  getStageMoves(pos, ADD_ALL_MOVES, &all);
  for (int i = 0; i < all.size(); ++i)
    if (pos.isLegal(all[i].move))
      legal.add(all[i].move);

  if (legal.size() == 0)
    return result;

  // Imported histories may contain moves impossible in this position.
  for (int i = 0; i < legal.size(); ++i) {
    const auto it = freq.find(moveToUci(legal[i].move));
    if (it != freq.end()) result.observations += it->second;
  }
  if (result.observations == 0) return result;

  constexpr double floorWeight = std::numeric_limits<double>::min();
  const double scale = std::max(1.0, alpha_);
  const double denom = result.observations / scale + (alpha_ / scale) * legal.size();
  result.moves.reserve(legal.size());
  for (int i = 0; i < legal.size(); ++i) {
    const std::string uci = moveToUci(legal[i].move);
    const auto it = freq.find(uci);
    const int count = (it == freq.end()) ? 0 : it->second;
    result.moves.push_back(PredictedMove{uci, std::max(floorWeight, (count / scale + alpha_ / scale) / denom)});
  }

  std::sort(result.moves.begin(), result.moves.end(),
            [](const PredictedMove& a, const PredictedMove& b) {
              if (a.probability != b.probability)
                return a.probability > b.probability;
              return a.uci < b.uci;
            });
  if (temperature_ != 1.0) {
    // The largest relative weight is exactly one even when every raw
    // power would underflow. Keep all legal alternatives scoreable.
    const double peak = result.moves.front().probability;
    double sum = 0;
    for (auto& m : result.moves) {
      m.probability = std::max(floorWeight, std::pow(m.probability / peak, temperature_));
      sum += m.probability;
    }
    for (auto& m : result.moves) m.probability /= sum;
  }
  return result;
}

} // namespace Tritium
