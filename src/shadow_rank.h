#pragma once
#include "probe.h"
#include "root_candidates.h"
#include "strategy.h"
#include "uci.h"
#include <cmath>
#include <set>

namespace Tritium {

struct ShadowResult {
  Move conventional = MOVE_NONE, hypothetical = MOVE_NONE;
  const char* reason = "incomplete";
};

// The caller supplies finished single-thread lines from this exact root.
// Outcomes are in [-1,1] from our perspective, one per game and position.
inline ShadowResult rankShadow(const Position& root, const std::vector<Move_Score>& lines,
                               const OpponentProfile& profile, bool confirmed) {
  if (lines.empty()) return {};
  const RootCandidates valid(root, lines, &Move_Score::score);
  if (valid.legal.size() != lines.size() || valid.best.move != lines.front().move) return {};
  const Move best = valid.best.move;
  if (!confirmed || profile.id.empty()) return {best, best, "identity"};
  if (!valid.canAdapt()) return {best, best, "forced"};
  const auto key = positionKey(root.toFenString());
  std::set<Move> unique;
  struct Evidence { size_t n = 0; double sum = 0; };
  std::vector<Evidence> stats(lines.size());
  for (size_t i = 0; i < lines.size(); ++i) {
    if (!unique.insert(lines[i].move).second) return {best, best, "duplicate"};
    const auto uci = moveToUci(lines[i].move);
    for (const auto& s : profile.strategies)
      if (s.positionKey == key && s.moveUci == uci && validOutcome(s.outcome)) {
        ++stats[i].n;
        stats[i].sum += s.outcome;
      }
  }

  // Require both lines to have support. Never replace the best by default.
  if (stats[0].n < 20) return {best, best, "sparse"};
  auto radius = [&](size_t n) {
    return std::sqrt(2 * std::log(40.0 * lines.size()) / n);
  };
  const double bestUpper = stats[0].sum / stats[0].n + radius(stats[0].n);
  std::vector<StrategyCandidate> eligible{{best, UCI::normalizeToCp(valid.best.score)}};
  for (size_t i = 1; i < lines.size(); ++i) {
    const auto& s = stats[i];
    // Check the unrounded gap at 240 internal units per 100 displayed cp.
    if (!valid.withinMargin(lines[i].score, 72) || s.n < 20) continue;
    if (s.sum / s.n - radius(s.n) <= bestUpper) continue;
    eligible.push_back({lines[i].move, UCI::normalizeToCp(lines[i].score)});
  }
  if (eligible.size() == 1) return {best, best, "insufficient-advantage"};
  const auto choice = AdaptiveStrategy(30, 50).choose(root, eligible, profile);
  return {best, choice.move, choice.move == best ? "objective" : "shadow"};
}
} // namespace Tritium
