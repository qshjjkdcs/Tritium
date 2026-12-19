// Self-test for the optional WDL estimate and the material fallback evaluator.
#include "evaluator.h"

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

  std::printf("evaluator_heads_selftest: OK\n");
  return 0;
}
