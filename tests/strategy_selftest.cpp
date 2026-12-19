// Self-test for adaptive candidate ranking within a safety margin (M8).
#include "strategy.h"

#include "move.h"
#include "position.h"
#include "zobrist.h"

#include <climits>
#include <cmath>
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

  // A tie break changes the move without conceding objective score.
  {
    Tritium::OpponentProfile profile;
    Tritium::recordStrategy(profile, start.toFenString(), d4, 1.0);
    const auto tie = strategy.choose(start, {{e4, 100}, {d4, 100}}, profile);
    const auto lower = strategy.choose(start, cands, profile);
    const auto same = strategy.choose(start, cands, {});
    if (!tie.changedMove() || tie.baseline != e4 || tie.move != d4 || tie.adapted
        || tie.objectiveCost || !lower.changedMove() || lower.objectiveCost != 10
        || same.changedMove() || same.objectiveCost || same.baseline != e4) {
      std::printf("FAIL: strategy decision audit\n");
      return 1;
    }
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

  {
    Tritium::OpponentProfile profile;
    Tritium::recordStrategy(profile, start.toFenString(), d4, 1.0);
    const Score win = SCORE_TB_WIN_IN_MAX_PLY, loss = SCORE_TB_LOSS_IN_MAX_PLY;
    for (Score best : {win, loss + 1, SCORE_MATE - 1, loss}) {
      const auto ch = strategy.choose(start, {{e4, best}, {d4, best - 1}}, profile);
      if (ch.move != e4 || ch.objective != best || ch.adapted) {
        std::printf("FAIL: forced score %d displaced\n", best); return 1;
      }
    }
    const Move illegal = createMove(SQ_A2, SQ_A5, MT_NORMAL);
    if (strategy.choose(start, {{illegal, 500}, {d4, SCORE_NONE}, {e4, 0}}, profile).move != e4)
      return 1;
    if (strategy.choose(start, {{MOVE_NONE, 1}, {d4, -SCORE_INFINITE}}, profile).move != MOVE_NONE)
      return 1;
    if (Tritium::AdaptiveStrategy(INT_MAX).choose(start, {{e4, -10}, {d4, -40}}, profile).move != d4)
      return 1;
    if (Tritium::AdaptiveStrategy(30, NAN).choose(start, {{d4, 90}, {e4, 100}}, profile).move != e4)
      return 1;
  }

  std::printf("strategy_selftest: OK\n");
  return 0;
}
