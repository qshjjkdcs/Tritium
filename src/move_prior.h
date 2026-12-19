#pragma once

#include "types.h"

#include <vector>

struct Position;

namespace Tritium {

// One move-prior entry. `prior` is a non-negative weight; the entries returned
// for a position form a normalized distribution over legal moves.
struct MovePriorEntry {
  Move move;
  double prior; // >= 0, sums to 1 over the returned (legal) moves
};

// v1 optional policy / move-prior contract (see EVALUATOR_ARCHITECTURE.md).
// A prior may only rank moves produced by the legal move generator; it must
// never generate a move or bypass the legality checks.
class IMovePrior {
public:
  virtual ~IMovePrior() = default;
  virtual std::vector<MovePriorEntry> prior(Position& pos) const = 0;
  virtual int version() const = 0;
};

// Heuristic baseline move prior (no trained network): MVV-LVA style capture
// value, promotion bonus and a small base weight for quiet moves.
class HeuristicMovePrior final : public IMovePrior {
public:
  std::vector<MovePriorEntry> prior(Position& pos) const override;
  int version() const override { return 1; }
};

} // namespace Tritium
