#include "strategy.h"

#include "move.h"
#include "position.h"
#include "probe.h"
#include "root_candidates.h"

#include <cmath>

namespace Tritium {

AdaptiveStrategy::AdaptiveStrategy(Score marginCp, double outcomeWeightCp)
    : margin_(marginCp < 0 ? 0 : marginCp),
      weight_(!std::isfinite(outcomeWeightCp) || outcomeWeightCp < 0.0 ? 0.0 : outcomeWeightCp) {}

StrategyChoice AdaptiveStrategy::choose(const Position& root,
                                        const std::vector<StrategyCandidate>& candidates,
                                        const OpponentProfile& profile) const {
  StrategyChoice choice;
  const RootCandidates ranked(root, candidates, &StrategyCandidate::objective);
  if (ranked.best.move == MOVE_NONE) return choice;
  choice.baseline = ranked.best.move;
  choice.move = choice.baseline;
  choice.objective = ranked.best.score;
  if (!ranked.canAdapt() || profile.strategies.empty()) return choice;

  const std::string key = positionKey(root.toFenString());

  bool have = false;
  double bestTotal = 0.0;
  for (const auto& c : ranked.legal) {
    if (!ranked.withinMargin(c.score, margin_))
      continue; // outside the safety margin: not eligible

    double sum = 0.0;
    std::size_t n = 0;
    const std::string uci = moveToUci(c.move);
    for (const auto& s : profile.strategies) {
      if (s.positionKey == key && s.moveUci == uci && validOutcome(s.outcome)) {
        sum += s.outcome;
        n++;
      }
    }
    const double value = n > 0 ? sum / n : 0.0;
    const double total = double(c.score) + weight_ * value;

    if (!have || total > bestTotal || (total == bestTotal && c.score > choice.objective)) {
      have = true;
      bestTotal = total;
      choice.move = c.move;
      choice.objective = c.score;
      choice.practicalValue = value;
    }
  }

  choice.objectiveCost = ranked.best.score - choice.objective;
  choice.adapted = choice.objectiveCost > 0;
  return choice;
}

void recordStrategy(OpponentProfile& profile, const std::string& fen, Move move, double outcome) {
  if (!validOutcome(outcome) || move == MOVE_NONE) return;
  StrategyRecord r;
  r.positionKey = positionKey(fen);
  r.moveUci = moveToUci(move);
  r.outcome = outcome;
  profile.strategies.push_back(r);
}

} // namespace Tritium
