// Self-test for the Tritium primary evaluator contract.
#include "evaluator.h"
#include "cuckoo.h"
#include "threads.h"
#include "tt.h"
#include "uci.h"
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

  // Material advantage must keep its sign when the turn changes.
  const struct { const char* fen; int sign; } cases[] = {
    {"4k3/8/8/8/8/8/3Q4/4K3 w - - 0 1",  1},
    {"4k3/8/8/8/8/8/3Q4/4K3 b - - 0 1",  1},
    {"4k3/3q4/8/8/8/8/8/4K3 w - - 0 1", -1},
    {"4k3/3q4/8/8/8/8/8/4K3 b - - 0 1", -1},
  };
  for (const auto& test : cases) {
    Position pos;
    pos.setToFen(test.fen);
    const Score score = evaluator.evaluate(pos);
    std::printf("%s = %d\n", test.fen, score);
    if (score * test.sign <= 0) {
      std::printf("FAIL: expected White-perspective evaluation\n");
      return 1;
    }
  }

  // Contract version.
  if (evaluator.version() != 1) {
    std::printf("FAIL: unexpected evaluator version\n");
    return 1;
  }

  // Equal scores alone cannot tell us whether the modular path was selected.
  Cuckoo::init();
  Search::init();
  UCI::init();
  Threads::setThreadCount(2);
  TT::resize(8);
  bool ok = true;
  auto checkDispatch = [&](const char* enabled, const char* contempt, bool expected) {
    UCI::Options["ModularEval"].set(enabled);
    UCI::Options["Contempt"].set(contempt);
    Search::Settings settings;
    settings.position = start;
    settings.depth = 3;
    settings.startTime = timeMillis();
    TT::nextSearch();
    Threads::startSearch(settings);
    Threads::waitForSearch();
    for (const auto* worker : Threads::searchThreads)
      if (worker->useModularEval != expected) ok = false;
  };
  checkDispatch("true", "0", true);
  checkDispatch("invalid", "0", true);
  checkDispatch("true", "120", false);
  checkDispatch("true", "0", true);
  checkDispatch("false", "0", false);
  Threads::setThreadCount(0);
  if (!ok) { std::printf("FAIL: evaluator dispatch\n"); return 1; }

  std::printf("evaluator_selftest: OK\n");
  return 0;
}

