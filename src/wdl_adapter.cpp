#include "wdl_adapter.h"
#include <cmath>

namespace Tritium {

EvaluationResult evaluateWithWdl(IEvaluator& primary, Position& position,
                                 const WdlTable* table, const WdlPolicy& policy) {
  using Clock = std::chrono::steady_clock;
  const Score score = primary.evaluate(position);
  auto fallback = [score](WdlStatus reason) {
    return EvaluationResult{score, std::nullopt, reason};
  };
  if (!policy.approvedModel) return fallback(WdlStatus::Disabled);
  if (!table) return fallback(WdlStatus::Missing);
  if (table->schema != 1 || table->modelId != policy.approvedModel ||
      table->kind == EvaluatorKind::Unknown || table->kind != primary.kind() ||
      table->evaluatorVersion != 1 || primary.version() != table->evaluatorVersion)
    return fallback(WdlStatus::Incompatible);
  if (Clock::now() >= policy.deadline) return fallback(WdlStatus::Late);
  if (!table->count || table->count > table->bins.size() ||
      table->lower <= SCORE_TB_LOSS_IN_MAX_PLY || table->lower >= SCORE_TB_WIN_IN_MAX_PLY)
    return fallback(WdlStatus::Invalid);

  const WdlTable::Bin* selected = nullptr;
  Score previous = table->lower - 1;
  for (size_t i = 0; i < table->count; ++i) {
    const auto& bin = table->bins[i];
    const auto& p = bin.probabilities;
    const auto valid = [](double x) { return x >= 0.0 && x <= 1.0; };
    if (bin.upper <= previous || bin.upper >= SCORE_TB_WIN_IN_MAX_PLY ||
        !valid(p.win) || !valid(p.draw) || !valid(p.loss) ||
        std::abs(p.win + p.draw + p.loss - 1.0) > 1e-9)
      return fallback(WdlStatus::Invalid);
    if (score > previous && score <= bin.upper) selected = &bin;
    previous = bin.upper;
  }
  if (!selected || !selected->samples || selected->samples < policy.minimumSamples)
    return fallback(WdlStatus::Unsupported);
  if (Clock::now() >= policy.deadline) return fallback(WdlStatus::Late);
  return {score, selected->probabilities, WdlStatus::Available};
}

} // namespace Tritium
