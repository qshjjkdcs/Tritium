#pragma once

#include "opponent.h"

#include <cstdint>
#include <string>
#include <vector>

namespace Tritium {

enum class GamePhase { Opening, Middlegame, Endgame };

// Phase from the FEN board, piece-weighted:
//   phase = 2*pawns + 3*(knights+bishops) + 5*rooks + 12*queens
// Opening: phase >= 70; Middlegame: phase >= 30; Endgame: otherwise.
GamePhase gamePhaseOf(const std::string& fen);

struct PhaseWeaknessStat {
  GamePhase phase;
  int count = 0;
  std::int64_t totalLossCp = 0;
};

// Counts the profile's recorded weaknesses per game phase.
std::vector<PhaseWeaknessStat> summarizeWeaknessesByPhase(const OpponentProfile& profile);

// A game phase in which the opponent's weaknesses concentrate.
struct WeaknessHotspot {
  GamePhase phase;
  int count = 0;
  double averageLossCp = 0.0;
};

// Returns phases with at least `minCount` weaknesses, descending by count.
std::vector<WeaknessHotspot> findWeaknessHotspots(const OpponentProfile& profile, int minCount = 2);

} // namespace Tritium
