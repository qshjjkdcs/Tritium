// Self-test for the Tritium primary evaluator contract.
#include "evaluator.h"
#include "position.h"
#include "zobrist.h"

#include <cstdio>
#include <cstdlib>

int main() {
  Zobrist::init();
  Bitboards::init();
  positionInit();
  NNUE::loadWeights();

  Tritium::NnueEvaluator evaluator;

  // Start position: finite and within a sane centipawn range.
  Position start;
  start.setToFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
  const Score startScore = evaluator.evaluate(start);
  std::printf("startpos eval = %d\n", startScore);
  if (startScore < -1000 || startScore > 1000) {
    std::printf("FAIL: startpos eval out of range\n");
    return 1;
  }

  // Bare kings: near-draw.
  Position bareKings;
  bareKings.setToFen("4k3/8/8/8/8/8/8/4K3 w - - 0 1");
  const Score bareScore = evaluator.evaluate(bareKings);
  std::printf("bare-kings eval = %d\n", bareScore);
  if (std::abs(bareScore) > 200) {
    std::printf("FAIL: bare-kings eval not near draw\n");
    return 1;
  }

  // Contract version.
  if (evaluator.version() != 1) {
    std::printf("FAIL: unexpected evaluator version\n");
    return 1;
  }

  std::printf("evaluator_selftest: OK\n");
  return 0;
}

