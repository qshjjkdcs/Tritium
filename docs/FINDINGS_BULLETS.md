# Findings — short bullets

## Engine correctness (M2)
- Evaluator sign bug: `NNUE::evaluate` is side-to-move perspective; the v1 contract is White perspective → wrapper must negate for Black (Astra PR #10).
- UCI parser accepted pseudo-legal-but-illegal moves (king into check) → legality filter added.
- Terminal root (no legal moves) indexed empty `rootMoves` → crash; now emits `bestmove 0000`.
- `go perft 0` used to start a search → returns 1; depth/limit validation via `from_chars`.
- Malformed/zero clocks caused runaway search → invalid limits rejected, zero own clock caps at depth 1.
- `setToFen` unsafe on malformed FEN → `isValidFen` gate; UCI prints `info string invalid fen`.
- Ponder added: no time limit until `ponderhit`; must also gate the time-management early-exit while pondering.
- NNUE incremental accumulator is bit-identical to fresh refresh (240 random plies).
- Contempt is applied before phase scaling → ModularEval path identical only when Contempt == 0.
- Draw: 50-move boundary 99/100, checkmate precedence, repetition key equality.
- 17 C++ suites + Node gates: core gate 110 pos / 3060 moves / 91005 replies, differential perft, timing, ponder, fuzz, humanlike, modular-eval.

## Adaptive intelligence (M5–M8; prototypes, offline)
- SEE weakness detector finds losing captures only; exposure-normalised rates still missing.
- Laplace response predictor: synthetic holdout top-1 up but log loss worse under drift.
- Drift mixture: shift −0.354 better; stable stream +0.013 worse.
- Probers/strategy must preserve forced outcomes and validate candidates against the legal generator.
- No strength claim; every adaptive feature is offline / evidence-gated.

## Infrastructure cores (M10–M16)
- autodev: analyze, verify, bench, experiment (core-gate/differential/timing/ponder/fuzz/humanlike/bench-determinism), cycle, history, compare, proposals, milestones, plan, queue, selfmod + undo.
- volunteer: coordinator (leases, heartbeat, redundancy) + worker with CpuBudget (cores, duty-cycle %) + GUI panel (consent, cores, CPU%, start/pause/stop).
- cloud: ObjectStore (sha256), SpendCap ledger, OfflineQueue.
- M13 tokens + research store; M14 manifest HMAC + staged rollout/rollback; M15 Bayesian detector + error records + micro-error mining; M16 version-keyed engine profile store.
- M9 human-like mode: 6 skills, 8 styles, depth cap 2–12, deterministic softmax, calibration monotonic 107.8 → 200.0.
- M4 GUI: local web GUI (board, engine control, settings, volunteer panel).

## Tooling lessons
- Node stdout chunks carry many lines → use a line queue, not one waiter per line.
- chess.js `moves()` returns SAN → use `{verbose:true}.lan` for UCI.
- Black pawns attack toward decreasing ranks.
- Makefile needs header dependency files (`-MMD -MP`) or objects go stale.
- selfmod needs whitelist + single match + verification + revert + backup.
- Bench node count 3,125,283 unchanged with all new options off.

## Timeline
- ~6–18 months with modest cloud budget; see `FINDINGS_PLAIN_ENGLISH.md`.

## M17-M23 foundation cores
- M17: Elo from score + logistic SPRT (tools/bench_stats.mjs).
- M18/M19: static website skeleton + SITE_OPERATIONS.md runbook.
- M20: UCB1 bandit arm selector (tools/meta_learning.mjs).
- M21: HighAdaptivityController - evidence gate for live, combined CPU budget (tools/modes.mjs).
- M22: hashed weakness packages + incremental update (tools/weakness_packages.mjs).
- M23: LifecycleLedger install/upgrade/rollback (tools/release.mjs).
- tests/foundation_m17_m23.test.mjs (5 groups); all local prototypes.
