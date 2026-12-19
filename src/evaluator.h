#pragma once

#include "types.h"

struct Position;

namespace Tritium {

// v1 primary position-evaluator contract.
//
// `evaluate` returns the conventional centipawn score from WHITE's
// perspective (positive is good for White). The score is phase-scaled and
// clamped so it never mixes with mate/tablebase sentinel scores. This is the
// authoritative conventional score used by alpha-beta/PVS.
//
// Optional WDL, policy/move-prior and opponent-intelligence outputs are
// separate interfaces and must never be confused with this centipawn score.
class IEvaluator {
public:
  virtual ~IEvaluator() = default;
  virtual Score evaluate(Position& pos) = 0;
  virtual int version() const = 0;
};

// Primary NNUE evaluator (the inherited Obsidian v16.0 network).
class NnueEvaluator final : public IEvaluator {
public:
  Score evaluate(Position& pos) override;
  int version() const override { return 1; }
};

} // namespace Tritium

