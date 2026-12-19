// Self-test for game-phase weakness analysis (M7).
#include "weakness_analysis.h"

#include "move.h"

#include <climits>
#include <cstdio>

int main() {
  using Tritium::GamePhase;

  if (Tritium::gamePhaseOf("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1") != GamePhase::Opening) {
    std::printf("FAIL: opening phase\n");
    return 1;
  }
  if (Tritium::gamePhaseOf("r7/pp3ppp/8/8/8/8/PP3PPP/R3K1k1 w - - 0 1") != GamePhase::Middlegame) {
    std::printf("FAIL: middlegame phase\n");
    return 1;
  }
  if (Tritium::gamePhaseOf("4k3/3r4/8/8/3P4/8/8/3RK3 b - - 0 1") != GamePhase::Endgame) {
    std::printf("FAIL: endgame phase\n");
    return 1;
  }

  Tritium::OpponentProfile profile;
  Tritium::Weakness w;
  w.move = createMove(SQ_D7, SQ_D4, MT_NORMAL);
  w.category = Tritium::WeaknessCategory::TacticalBlunder;

  w.fen = "4k3/3r4/8/8/3P4/8/8/3RK3 b - - 0 1"; w.seeLossCp = 500;
  profile.weaknesses.push_back(w);
  w.fen = "4k3/3r4/8/8/3P4/8/8/3RK3 b - - 0 1"; w.seeLossCp = 300;
  profile.weaknesses.push_back(w);
  w.fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"; w.seeLossCp = 100;
  profile.weaknesses.push_back(w);

  const auto stats = Tritium::summarizeWeaknessesByPhase(profile);
  int opening = 0, endgame = 0;
  for (const auto& s : stats) {
    if (s.phase == GamePhase::Opening) opening = s.count;
    if (s.phase == GamePhase::Endgame) endgame = s.count;
  }
  if (opening != 1 || endgame != 2) { std::printf("FAIL: phase counts\n"); return 1; }

  const auto hotspots = Tritium::findWeaknessHotspots(profile, 2);
  if (hotspots.size() != 1 || hotspots[0].phase != GamePhase::Endgame || hotspots[0].count != 2) {
    std::printf("FAIL: hotspot\n");
    return 1;
  }
  if (hotspots[0].averageLossCp != 400.0) { std::printf("FAIL: average loss\n"); return 1; }

  profile.weaknesses.clear();
  w.seeLossCp = INT_MAX;
  profile.weaknesses.assign(2, w);
  const auto large = Tritium::findWeaknessHotspots(profile, 2);
  if (large.size() != 1 || large.front().averageLossCp != INT_MAX) {
    std::printf("FAIL: loss sum overflow\n"); return 1;
  }

  std::printf("weakness_analysis_selftest: OK\n");
  return 0;
}
