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
enum class EvaluatorKind { Unknown, Nnue, Material };

class IEvaluator {
public:
  virtual EvaluatorKind kind() const { return EvaluatorKind::Unknown; }
  virtual ~IEvaluator() = default;
  virtual Score evaluate(Position& pos) = 0;
  virtual int version() const = 0;
};

// Primary NNUE evaluator (the inherited Obsidian v16.0 network).
class NnueEvaluator final : public IEvaluator {
public:
  EvaluatorKind kind() const override { return EvaluatorKind::Nnue; }
  Score evaluate(Position& pos) override;
  int version() const override { return 1; }
};

// Optional WDL output from WHITE's perspective (probabilities sum to 1).
// NOTE: this is a logistic heuristic mapping of the centipawn score — the
// inherited network has no trained WDL head, so it is not a calibrated model.
struct WdlEstimate {
  double win = 0.0;
  double draw = 0.0;
  double loss = 0.0;
};

WdlEstimate wdlFromScore(Score whiteCp);

// Deterministic, dependency-free material-only fallback evaluator (White
// perspective, centipawns). For ablation and for paths where the primary
// NNUE is unavailable.
class MaterialEvaluator final : public IEvaluator {
public:
  EvaluatorKind kind() const override { return EvaluatorKind::Material; }
  Score evaluate(Position& pos) override;
  int version() const override { return 1; }
};

} // namespace Tritium
