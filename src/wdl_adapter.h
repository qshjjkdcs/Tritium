#pragma once

#include "evaluator.h"
#include <array>
#include <chrono>
#include <optional>

namespace Tritium {

// Immutable while shared. Bins are inclusive upper bounds in the raw White
// score units of evaluator v1. No extrapolation outside the fitted interval.
struct WdlTable {
  struct Bin {
    Score upper;
    WdlEstimate probabilities;
    unsigned samples;
  };
  unsigned schema = 1;
  uint64_t modelId = 0;
  EvaluatorKind kind = EvaluatorKind::Unknown;
  int evaluatorVersion = 1;
  Score lower = 0;
  size_t count = 0;
  std::array<Bin, 64> bins{};
};

enum class WdlStatus { Disabled, Missing, Incompatible, Invalid, Unsupported, Late, Available };

struct WdlPolicy {
  uint64_t approvedModel = 0;
  unsigned minimumSamples = 1;
  std::chrono::steady_clock::time_point deadline{};
};

struct EvaluationResult {
  Score whiteScore;
  std::optional<WdlEstimate> whiteWdl;
  WdlStatus status;
};

// Offline adapter. The primary is mandatory and the only source of score.
// An optional failure never substitutes a material score or heuristic WDL.
EvaluationResult evaluateWithWdl(IEvaluator& primary, Position& position,
                                 const WdlTable* table, const WdlPolicy& policy);

} // namespace Tritium
