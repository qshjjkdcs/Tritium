#include "tritium_mobile.h"
#include "bitboard.h"
#include "cuckoo.h"
#include "nnue.h"
#include "position.h"
#include "search.h"
#include "threads.h"
#include "tt.h"
#include "uci.h"
#include "zobrist.h"

namespace {
bool initialized = false;
constexpr int InvalidFenScore = 32002;
}

extern "C" int tritium_mobile_init(void) {
  if (initialized) return 1;
  Zobrist::init();
  Bitboards::init();
  positionInit();
  Cuckoo::init();
  Search::init();
  UCI::init();
  Threads::setThreadCount(1);
  TT::resize(16);
  if (!NNUE::loadWeights()) return 0;
  initialized = true;
  return 1;
}

extern "C" int32_t tritium_mobile_evaluate_fen(const char* fen) {
  if (!initialized || !fen) return InvalidFenScore;
  Position pos;
  if (!tryLoadFen(pos, fen)) return InvalidFenScore;
  NNUE::Accumulator acc;
  acc.refresh(pos, WHITE);
  acc.refresh(pos, BLACK);
  return NNUE::evaluate(pos, acc);
}

extern "C" int tritium_mobile_search_fen(const char* fen, int depth,
                                         uint64_t* out_nodes, int32_t* out_best_move) {
  if (!initialized || !fen || depth < 1 || depth >= 120) return 0;
  Search::Settings settings;
  settings.position = Position();
  if (!tryLoadFen(settings.position, fen)) return 0;
  settings.depth = depth;
  settings.startTime = timeMillis();
  Move best = 0;
  settings.selectedMove = &best;
  TT::nextSearch();
  Threads::startSearch(settings);
  Threads::waitForSearch();
  if (out_nodes) *out_nodes = Threads::totalNodes();
  if (out_best_move) *out_best_move = best;
  return 1;
}

extern "C" void tritium_mobile_reset_search_state(void) {
  if (initialized) TT::clear();
}
