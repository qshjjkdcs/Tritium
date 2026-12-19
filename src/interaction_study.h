#pragma once
#include "movegen.h"
#include "position.h"
#include "weakness.h"
#include <array>
#include <cmath>

namespace Tritium {

// One trial per game per cell. An opportunity requires a losing normal
// capture and at least one legal alternative that is not flagged by SEE.
struct InteractionStudy {
  struct Cell { unsigned games = 0, flagged = 0; };
  std::array<Cell, 4> cells{};
  using Seen = std::array<bool, 4>;

  void observe(const Position& pos, Move played, Seen& seen) {
    const unsigned cell = (pos.checkers ? 2u : 0u) + (pos.pieces(QUEEN) ? 1u : 0u);
    if (seen[cell]) return;
    MoveList moves;
    getStageMoves(pos, ADD_ALL_MOVES, &moves);
    bool opportunity = false, alternative = false, hit = false, found = false;
    for (int i = 0; i < moves.size(); ++i) {
      const Move m = moves[i].move;
      if (!pos.isLegal(m)) continue;
      Weakness w;
      const bool flagged = WeaknessDetector().analyze(pos, m, w);
      opportunity |= flagged;
      alternative |= !flagged;
      if (m == played) { hit = flagged; found = true; }
    }
    if (!found || !opportunity || !alternative) return;
    seen[cell] = true;
    ++cells[cell].games;
    cells[cell].flagged += hit;
  }

  struct Contrast {
    bool supported = false;
    double effect = 0, lower = 0, upper = 0;
  };

  enum class Design { Single, TwoPeriods };

  Contrast contrast(Design design = Design::Single) const {
    const double cellsTested = design == Design::Single ? 4 : 8;
    Contrast result;
    for (unsigned i = 0; i < 4; ++i) {
      const auto& c = cells[i];
      if (c.games < 20 || c.flagged > c.games) return {};
      const double rate = double(c.flagged) / c.games;
      // Simultaneous Hoeffding bounds for all reported rates via union bound.
      const double radius = std::sqrt(std::log(40.0 * cellsTested) / (2 * c.games));
      const double lo = std::max(0.0, rate - radius), hi = std::min(1.0, rate + radius);
      const bool positive = i == 0 || i == 3;
      result.effect += positive ? rate : -rate;
      result.lower += positive ? lo : -hi;
      result.upper += positive ? hi : -lo;
    }
    result.supported = true;
    return result;
  }

  static const char* replication(const Contrast& early, const Contrast& late) {
    if (!early.supported || !late.supported) return "sparse";
    const auto direction = [](const Contrast& c) {
      return c.lower > 0 ? 1 : c.upper < 0 ? -1 : 0;
    };
    const int a = direction(early), b = direction(late);
    if (!a || !b) return "inconclusive";
    if (a != b) return "reversed";
    return a > 0 ? "positive" : "negative";
  }
};
} // namespace Tritium
