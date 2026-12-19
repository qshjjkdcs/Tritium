#pragma once

#include "prediction.h"
#include <algorithm>
#include <array>
#include <numeric>
#include <cmath>
#include <unordered_map>

namespace Tritium {

// One exact position and one opponent per instance. The caller supplies legal
// UCI moves from the generator and validates observations before updating.
class ReplyMixture {
  struct Counts { size_t history = 0; double recent = 0; };
  using Triple = std::array<double, 3>;
  std::unordered_map<std::string, Counts> counts;
  size_t visits = 0;
  double recentMass = 0;
  Triple weights{1.0/3, 1.0/3, 1.0/3};

  Triple probabilities(const std::string& move, size_t legal) const {
    const auto it = counts.find(move);
    const Counts c = it == counts.end() ? Counts{} : it->second;
    return {1.0 / legal, (c.history + 0.5) / (visits + 0.5 * legal),
            (c.recent + 0.5) / (recentMass + 0.5 * legal)};
  }

public:
  std::vector<PredictedMove> predict(std::vector<PredictedMove> result) const {
    if (visits == 0 || result.size() <= 1) return result;
    for (auto& move : result) {
      const auto p = probabilities(move.uci, result.size());
      move.probability = std::inner_product(weights.begin(), weights.end(), p.begin(), 0.0);
    }
    std::sort(result.begin(), result.end(), [](const auto& a, const auto& b) {
      if (a.probability != b.probability) return a.probability > b.probability;
      return a.uci < b.uci;
    });
    return result;
  }

  // Compare pre-update experts. Ignore forced replies and sparse contexts.
  // This diagnostic never changes weights or contributes to a prediction.
  bool recentEvidence(const std::string& move, size_t legal, double& logRatio, double& guarded) const {
    if (legal <= 1 || visits < 20) return false;
    const auto p = probabilities(move, legal);
    logRatio = std::log(p[2] / p[1]);
    guarded = std::log(p[2] / std::max(p[0], p[1]));
    return true;
  }

  void observe(const std::string& move, size_t legal) {
    if (legal <= 1) return; // a forced reply offers no behavioral evidence
    // Score experts on their pre-update likelihoods. Fixed share allows
    // a previously inaccurate expert to recover after behavior changes.
    const auto p = probabilities(move, legal);
    const double mass = std::inner_product(weights.begin(), weights.end(), p.begin(), 0.0);
    for (size_t i = 0; i < weights.size(); ++i)
      weights[i] = 0.98 * weights[i] * p[i] / mass + 0.02 / weights.size();
    for (auto& entry : counts) entry.second.recent *= 0.85;
    auto& c = counts[move];
    ++c.history;
    ++visits;
    c.recent += 1;
    recentMass = 0.85 * recentMass + 1;
  }
};

} // namespace Tritium
