#include "strategy.h"

#include "move.h"
#include "position.h"
#include "probe.h"

#include <algorithm>

namespace Tritium {

AdaptiveStrategy::AdaptiveStrategy(Score marginCp, double outcomeWeightCp)
    : margin_(marginCp < 0 ? 0 : marginCp), weight_(outcomeWeightCp < 0.0 ? 0.0 : outcomeWeightCp) {}

StrategyChoice AdaptiveStrategy::choose(const Position& root,
                                        const std::vector<StrategyCandidate>& candidates,
                                        const OpponentProfile& profile) const {
  StrategyChoice choice;
  if (candidates.empty())
    return choice;

  Score best = candidates.front().objective;
  for (const auto& c : candidates)
    best = std::max(best, c.objective);

  const std::string key = positionKey(root.toFenString());

  bool have = false;
  double bestTotal = 0.0;
  for (const auto& c : candidates) {
    if (c.objective < best - margin_)
      continue; // outside the safety margin: not eligible

    double sum = 0.0;
    int n = 0;
    const std::string uci = moveToUci(c.move);
    for (const auto& s : profile.strategies) {
      if (s.positionKey == key && s.moveUci == uci) {
        sum += s.outcome;
        n++;
      }
    }
    const double value = n > 0 ? sum / n : 0.0;
    const double total = double(c.objective) + weight_ * value;

    if (!have || total > bestTotal || (total == bestTotal && c.objective > choice.objective)) {
      have = true;
      bestTotal = total;
      choice.move = c.move;
      choice.objective = c.objective;
      choice.practicalValue = value;
    }
  }

  choice.adapted = choice.objective < best;
  return choice;
}

void recordStrategy(OpponentProfile& profile, const std::string& fen, Move move, double outcome) {
  StrategyRecord r;
  r.positionKey = positionKey(fen);
  r.moveUci = moveToUci(move);
  r.outcome = outcome;
  profile.strategies.push_back(r);
}

} // namespace Tritium
