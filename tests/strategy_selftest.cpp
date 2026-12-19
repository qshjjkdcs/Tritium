// Self-test for adaptive candidate ranking within a safety margin (M8).
#include "strategy.h"

#include "move.h"
#include "position.h"
#include "zobrist.h"

#include <cstdio>
#include <vector>

int main() {
  Zobrist::init();
  Bitboards::init();
  positionInit();

  Position start;
  start.setToFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");

  const Move e4 = createMove(SQ_E2, SQ_E4, MT_NORMAL);
  const Move d4 = createMove(SQ_D2, SQ_D4, MT_NORMAL);
  const Move a3 = createMove(SQ_A2, SQ_A3, MT_NORMAL);

  const std::vector<Tritium::StrategyCandidate> cands = {{e4, 100}, {d4, 90}, {a3, 20}};
  Tritium::AdaptiveStrategy strategy(30, 50.0);

  // No memory: pick the best objective move.
  {
    Tritium::OpponentProfile profile;
    const auto ch = strategy.choose(start, cands, profile);
    if (ch.move != e4 || ch.adapted) { std::printf("FAIL: no-memory choice\n"); return 1; }
  }

  // Memory favours d4 (within margin) -> adapt to d4.
  {
    Tritium::OpponentProfile profile;
    Tritium::recordStrategy(profile, start.toFenString(), d4, 1.0);
    const auto ch = strategy.choose(start, cands, profile);
    std::printf("adapted move = %s (objective %d, value %.2f)\n",
                Tritium::moveToUci(ch.move).c_str(), ch.objective, ch.practicalValue);
    if (ch.move != d4 || !ch.adapted || ch.objective != 90) { std::printf("FAIL: adapted choice\n"); return 1; }
  }

  // Memory favours a3, but a3 is outside the safety margin -> ignore.
  {
    Tritium::OpponentProfile profile;
    Tritium::recordStrategy(profile, start.toFenString(), a3, 1.0);
    const auto ch = strategy.choose(start, cands, profile);
    if (ch.move != e4 || ch.adapted) { std::printf("FAIL: margin ignored\n"); return 1; }
  }

  // Negative memory for d4 -> stay with the best objective move.
  {
    Tritium::OpponentProfile profile;
    Tritium::recordStrategy(profile, start.toFenString(), d4, -1.0);
    const auto ch = strategy.choose(start, cands, profile);
    if (ch.move != e4 || ch.adapted) { std::printf("FAIL: negative memory\n"); return 1; }
  }

  std::printf("strategy_selftest: OK\n");
  return 0;
}
