// Regression test for timeman tiny-clock clamp (2026-12-22).
// Before the fix maximumTime = time*0.8 - MoveOverhead could be negative.
#include "timeman.h"
#include "search.h"
#include "uci.h"
#include <cstdio>

static bool check(int64_t timeMs, int overhead, Color us) {
  UCI::init();
  UCI::Options["Move Overhead"].set(std::to_string(overhead));
  Search::Settings s;
  s.time[WHITE] = s.time[BLACK] = 0;
  s.inc[WHITE] = s.inc[BLACK] = 0;
  s.movestogo = 0;
  s.time[us] = timeMs;
  int64_t optimum = 0, maximum = 0;
  TimeMan::calcOptimumTime(s, us, &optimum, &maximum);
  const bool ok = maximum >= 1 && optimum >= 0 && optimum <= maximum;
  std::printf("%s time=%lld overhead=%d -> optimum=%lld maximum=%lld\n",
              ok ? "ok" : "FAIL", (long long)timeMs, overhead,
              (long long)optimum, (long long)maximum);
  return ok;
}

int main() {
  bool ok = true;
  ok &= check(5, 100, WHITE);    // old formula: 4 - 100 = -96
  ok &= check(1, 10, WHITE);     // old formula: 0.8 - 10 -> 0 (int trunc cast)
  ok &= check(50, 10, BLACK);    // 40 - 10 = 30 normal
  ok &= check(60000, 10, WHITE); // normal clock unaffected
  if (!ok) return 1;
  std::printf("timeman_tiny_clock_selftest: OK\n");
  return 0;
}
