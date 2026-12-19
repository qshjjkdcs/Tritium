// Self-test for the optional WDL estimate and the material fallback evaluator.
#include "wdl_adapter.h"

#include "position.h"
#include "zobrist.h"

#include <cmath>
#include <cstdio>

int main() {
  Zobrist::init();
  Bitboards::init();
  positionInit();

  const auto eq = Tritium::wdlFromScore(0);
  std::printf("wdl(0) = %.4f %.4f %.4f\n", eq.win, eq.draw, eq.loss);
  if (std::fabs(eq.win - 0.25) > 1e-9 || std::fabs(eq.draw - 0.5) > 1e-9
      || std::fabs(eq.loss - 0.25) > 1e-9) {
    std::printf("FAIL: wdl at 0\n");
    return 1;
  }

  const auto hi = Tritium::wdlFromScore(3000);
  const auto lo = Tritium::wdlFromScore(-3000);
  if (hi.win < 0.999 || lo.loss < 0.999) { std::printf("FAIL: wdl extremes\n"); return 1; }
  for (const auto& e : {eq, hi, lo}) {
    const double s = e.win + e.draw + e.loss;
    if (std::fabs(s - 1.0) > 1e-9) { std::printf("FAIL: wdl sums to %.12f\n", s); return 1; }
  }
  if (Tritium::wdlFromScore(200).win <= Tritium::wdlFromScore(100).win) {
    std::printf("FAIL: wdl monotonic\n");
    return 1;
  }

  Tritium::MaterialEvaluator me;
  Position start;
  start.setToFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
  if (me.evaluate(start) != 0) { std::printf("FAIL: material startpos\n"); return 1; }

  Position up;
  up.setToFen("4k3/8/8/8/8/8/8/Q3K3 w - - 0 1");
  if (me.evaluate(up) != 1210) { std::printf("FAIL: material queen-up %d\n", me.evaluate(up)); return 1; }

  Position upBlack;
  upBlack.setToFen("4k3/8/8/8/8/8/8/Q3K3 b - - 0 1");
  if (me.evaluate(upBlack) != 1210) { std::printf("FAIL: material perspective\n"); return 1; }

  using namespace Tritium;
  using Clock = std::chrono::steady_clock;
  WdlTable table;
  table.modelId = 42;
  table.kind = EvaluatorKind::Material;
  table.lower = -1500;
  table.count = 2;
  table.bins[0] = {0, {0.25, 0.5, 0.25}, 200};
  table.bins[1] = {1210, {0.8, 0.1, 0.1}, 100};
  WdlPolicy policy{42, 100, Clock::time_point::max()};
  auto check = [&](const WdlTable* t, WdlStatus status) {
    const auto r = evaluateWithWdl(me, upBlack, t, policy);
    return r.whiteScore == 1210 && r.status == status &&
           r.whiteWdl.has_value() == (status == WdlStatus::Available) &&
           (!r.whiteWdl || r.whiteWdl->win == 0.8);
  };
  if (!check(&table, WdlStatus::Available) || !check(nullptr, WdlStatus::Missing)) return 1;
  const auto boundary = evaluateWithWdl(me, start, &table, policy);
  if (!boundary.whiteWdl || boundary.whiteWdl->draw != 0.5) return 1;
  policy.approvedModel = 0;
  if (!check(&table, WdlStatus::Disabled)) return 1;
  policy.approvedModel = 43;
  if (!check(&table, WdlStatus::Incompatible)) return 1;
  policy.approvedModel = 42;
  policy.deadline = Clock::time_point::min();
  if (!check(&table, WdlStatus::Late)) return 1;
  policy.deadline = Clock::time_point::max();
  table.bins[1].samples = 99;
  if (!check(&table, WdlStatus::Unsupported)) return 1;
  table.bins[1].samples = 100;
  table.bins[1].upper = 1209;
  if (!check(&table, WdlStatus::Unsupported)) return 1;
  table.bins[1].upper = 1210;
  for (double bad : {double(NAN), double(INFINITY), -0.1, 0.7}) {
    table.bins[0].probabilities.win = bad;
    if (!check(&table, WdlStatus::Invalid)) return 1;
  }
  table.count = 65;
  if (!check(&table, WdlStatus::Invalid)) return 1;
  NNUE::loadWeights();
  NnueEvaluator primary;
  if (evaluateWithWdl(primary, upBlack, &table, policy).status != WdlStatus::Incompatible) return 1;
  table.kind = EvaluatorKind::Nnue;
  const auto safe = evaluateWithWdl(primary, upBlack, &table, policy);
  if (safe.whiteWdl || safe.whiteScore != primary.evaluate(upBlack)) return 1;

  std::printf("evaluator_heads_selftest: OK\n");
  return 0;
}
