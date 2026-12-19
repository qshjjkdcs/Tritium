#include "weakness_analysis.h"

#include <algorithm>

namespace Tritium {

GamePhase gamePhaseOf(const std::string& fen) {
  const std::size_t sp = fen.find(' ');
  const std::string board = (sp == std::string::npos) ? fen : fen.substr(0, sp);

  int pawns = 0, minor = 0, rooks = 0, queens = 0;
  for (char ch : board) {
    switch (ch) {
    case 'p': case 'P': ++pawns; break;
    case 'n': case 'N': case 'b': case 'B': ++minor; break;
    case 'r': case 'R': ++rooks; break;
    case 'q': case 'Q': ++queens; break;
    default: break;
    }
  }
  const int phase = 2 * pawns + 3 * minor + 5 * rooks + 12 * queens;
  if (phase >= 70) return GamePhase::Opening;
  if (phase >= 30) return GamePhase::Middlegame;
  return GamePhase::Endgame;
}

std::vector<PhaseWeaknessStat> summarizeWeaknessesByPhase(const OpponentProfile& profile) {
  PhaseWeaknessStat stats[3];
  stats[0].phase = GamePhase::Opening;
  stats[1].phase = GamePhase::Middlegame;
  stats[2].phase = GamePhase::Endgame;

  for (const auto& w : profile.weaknesses) {
    const GamePhase gp = gamePhaseOf(w.fen);
    const int idx = (gp == GamePhase::Opening) ? 0 : (gp == GamePhase::Middlegame) ? 1 : 2;
    stats[idx].count++;
    stats[idx].totalLossCp += w.seeLossCp;
  }

  std::vector<PhaseWeaknessStat> out;
  for (const auto& s : stats)
    if (s.count > 0)
      out.push_back(s);
  return out;
}

std::vector<WeaknessHotspot> findWeaknessHotspots(const OpponentProfile& profile, int minCount) {
  std::vector<WeaknessHotspot> out;
  for (const auto& s : summarizeWeaknessesByPhase(profile)) {
    if (s.count >= minCount)
      out.push_back(WeaknessHotspot{s.phase, s.count,
                                    s.count ? double(s.totalLossCp) / double(s.count) : 0.0});
  }
  std::sort(out.begin(), out.end(), [](const WeaknessHotspot& a, const WeaknessHotspot& b) {
    if (a.count != b.count)
      return a.count > b.count;
    return a.averageLossCp > b.averageLossCp;
  });
  return out;
}

} // namespace Tritium
