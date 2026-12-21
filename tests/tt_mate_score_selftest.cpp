// Regression test for the TT losing-mate score adjustment bug (2026-12-22).
// Entry::store used to test the previous stored 'score' instead of the incoming
// '_score' when applying ply-distance adjustment to losing-mate bounds.
#include "tt.h"
#include <cstdio>

static bool roundTrip(Score original, TT::Flag flag, Key key, const char* name) {
  TT::Entry e{};
  e.store(key, flag, 4, MOVE_NONE, original, 0, false, 3);
  const Score got = e.getScore(3);
  if (got != original) {
    std::printf("FAIL %s: stored/reloaded score %d, expected %d\n", name, int(got), int(original));
    return false;
  }
  std::printf("ok %s: %d\n", name, int(got));
  return true;
}

int main() {
  bool ok = true;
  ok &= roundTrip(SCORE_MATE - 5, TT::FLAG_LOWER, 0, "winning-mate round-trip");
  ok &= roundTrip(-SCORE_MATE + 5, TT::FLAG_UPPER, 1, "losing-mate round-trip");
  if (!ok) return 1;
  std::printf("tt_mate_score_selftest: OK\n");
  return 0;
}
