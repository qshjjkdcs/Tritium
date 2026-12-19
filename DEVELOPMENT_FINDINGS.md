# Development findings (session record)

Condensed findings from the milestone work, kept so later work does not repeat
the same mistakes.

## Evaluator / NNUE
- `NNUE::evaluate` is **side-to-move** perspective; the v1 `IEvaluator`
  contract is **White** perspective → the wrapper must negate for Black
  (Astra PR #10).
- Incremental accumulator path is bit-identical to a fresh refresh
  (240 random plies test, `nnue_incremental_parity_selftest`).
- Contempt is applied *before* phase scaling; the ModularEval path is
  value-identical only when Contempt == 0.
- The "WDL head" is a logistic heuristic (draw 0.5 at 0 cp) — not calibrated;
  the inherited net has no WDL/policy outputs. Policy/move-prior head is an
  interface + heuristic baseline only.

## Chess core / UCI
- Zero-time perft divided by zero (crash); `getLsb_bb` signed negation UB.
- `UCI::stringToMove` accepted pseudo-legal-but-illegal moves (king into
  check) → legality filter added.
- Terminal root (no legal moves) indexed an empty rootMoves → crash; now
  emits bestmove 0000.
- Malformed / zero clocks: invalid limits rejected; zero own clock caps
  search at depth 1.
- `setToFen` unsafe on malformed input → `isValidFen` gate; UCI rejects.
- Ponder: no time limit until `ponderhit`; the time-management early-exit
  block must also be gated while pondering (uninitialised optimumTime bug).
- Draw tests: 50-move boundary 99/100, checkmate precedence, repetition key
  equality.

## Adaptive intelligence (M5–M8)
- Weakness detector: SEE losing captures only; exposure/opportunity
  normalisation still missing → synthetic only.
- Prediction: Laplace-smoothed over legal moves; synthetic holdout showed
  better top-1 but worse log loss under drift → calibration is the open
  problem.
- Drift mixture improves shifted streams but slightly worsens stable log
  loss (+0.013).
- Prober/strategy must preserve forced (tablebase/mate) outcomes and validate
  candidates against the legal generator.
- Everything adaptive is offline until paired-match evidence exists.

## Tooling lessons
- Node data events deliver multiple lines per chunk → line-queue readers,
  not per-line waiters.
- chess.js `moves()` returns SAN; use `{verbose:true}.lan` for UCI.
- Black pawns attack toward decreasing ranks.
- `make` without header deps gave stale objects → `-MMD -MP` dependency
  files.
- autodev selfmod: whitelist + single match + verify + auto-revert +
  backup/undo.

## Open risks / evidence
- No strength claim for adaptive features; bench node count 3,125,283
  unchanged with options off.
- M5–M8 remain prototypes; real-data validation needs the data/training
  layer (M10/M12/M17).
- M11 volunteer: coordinator core + worker with CPU budget; no
  network/signing/sandbox yet.
- M12–M16 are local prototypes (see CLOUD_INFRASTRUCTURE.md,
  VOLUNTEER_RESEARCH.md).
