// Headless portability smoke test for the Tritium core intended for iOS embedding.
#include "bitboard.h"
#include "cuckoo.h"
#include "nnue.h"
#include "position.h"
#include "search.h"
#include "threads.h"
#include "tt.h"
#include "uci.h"
#include "zobrist.h"
#include <iostream>

int main() {
  Zobrist::init();
  Bitboards::init();
  positionInit();
  Cuckoo::init();
  Search::init();
  UCI::init();
  Threads::setThreadCount(1);
  TT::resize(16);
  NNUE::loadWeights();
  Position pos;
  if (!tryLoadFen(pos, "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1")) return 2;
  std::cout << "FusionMobile core smoke: FEN ok, key=" << pos.key << "\n";
  NNUE::Accumulator acc;
  acc.refresh(pos, WHITE);
  acc.refresh(pos, BLACK);
  std::cout << "staticEval=" << NNUE::evaluate(pos, acc) << "\n";
  Search::Settings settings;
  settings.position = pos;
  settings.depth = 4;
  settings.startTime = timeMillis();
  Move best = 0;
  settings.selectedMove = &best;
  TT::nextSearch();
  Threads::startSearch(settings);
  Threads::waitForSearch();
  std::cout << "depth4 best=" << best << " nodes=" << settings.nodes
            << " totalNodes=" << Threads::totalNodes() << "\n";
  return 0;
}
