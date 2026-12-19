#pragma once

#include "types.h"

#include <string>

struct Position;

namespace Tritium {

enum class WeaknessCategory {
  TacticalBlunder, // a capture that loses material under static exchange
};

// A suspected weakness observed in an opponent's move.
struct Weakness {
  std::string fen; // position before the move (opponent to move)
  Move move;       // the move played
  WeaknessCategory category;
  int seeLossCp = 0; // lower bound of material lost under SEE (centipawns)
};

// Detects simple, reproducible tactical weaknesses using Static Exchange
// Evaluation on the opponent's captures. This is the first, provably-correct
// weakness signal; richer signals (positional, time-pressure, etc.) come later.
class WeaknessDetector {
public:
  // Returns true (and fills `out`) when `move` is a capture that loses
  // material for the side to move.
  bool analyze(const Position& before, Move move, Weakness& out) const;
};

} // namespace Tritium
