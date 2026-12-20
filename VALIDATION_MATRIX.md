# Validation matrix — what actually checks each milestone

Snapshot 2026-12-20 (gates refreshed). Evidence = tests/gates that ran. "Prototype" means it is
not validated for real play.

| ID | Milestone | Validation evidence | Status |
|---|---|---|---|
| M0 | Architecture & docs | docs reviewed in audits #11/#49 | complete |
| M1 | Baseline import | CI build, bench 3,125,283 nodes, core gate | complete |
| M2 | Correctness gate | perft gate (110 pos / 3060 moves / 91005 leaves), differential perft 24/24, ASan CI, fuzz 120 cmds, history/ponder/draw selftests, checkmate -> 0000 | in dev, re-audit pending |
| M3 | Evaluator contracts | evaluator selftests, wdl adapter, move_prior selftest, modular eval gate 5 OK, extra tests from PRs #44/#35 | in dev |
| M4 | GUI | tests/gui.test.mjs, tests/gui_volunteer.test.mjs | in dev |
| M5 | Opponent intelligence | synthetic profile tests in CI, real-game holdout pipeline | prototype |
| M6 | Response prediction | prediction_selftest (alpha + temperature), holdout (868 usable games; adaptive top1 13.5% vs 4.2%), alpha/temperature sweeps; ECE gap open | prototype |
| M7 | Hidden weakness & probing | shadow_lab / history gate; #48 replication (re-landed) | prototype |
| M8 | Strategy | shadow strategy tests, adaptive state tests | prototype |
| M9 | Human-like mode | humanlike_selftest + humanlike_gate (skills, styles, determinism), assertions-enabled build check | in dev, re-audit pending |
| M10 | AutonomousDeveloper | tests/autodev.test.mjs (6 groups); experiments core/modular/shadow/history run pass | in dev |
| M11 | Volunteer | tests/volunteer.test.mjs, volunteer_worker.test.mjs (incl. audit #49 regressions), gui_volunteer | in dev |
| M12 | Cloud infra | tests/cloud.test.mjs (incl. two-writer cap regression) | in dev |
| M13 | Community services | tests/community_release_intel.test.mjs (tokens, research store) | in dev |
| M14 | Release automation | same test file (manifest HMAC, rollout) | in dev |
| M15 | Engine detection & intel | same test file (BayesianDetector, micro-error mining) | in dev |
| M16 | Engine adaptation | engine_signal + engine_gate tests (PR #53/#54), engine_adapt | in dev |
| M17 | Engine matches & stats | bench_stats tests, uci_match vs Stockfish sf_19 (54 games), vs Tritium 200 (2-0) | in dev |
| M18 | Website | website/index.html skeleton, SITE_OPERATIONS.md | in dev (no domain) |
| M19 | Site ops | SITE_OPERATIONS.md runbook only | in dev (no automation) |
| M20 | Meta-learning | UCB bandit test (foundation) | in dev |
| M21 | Live/Background modes | HighAdaptivityController test (evidence gate, budget) | in dev |
| M22 | Weakness packages | package hash/verify/incremental update test | in dev |
| M23 | Upgrade lifecycle | LifecycleLedger install/upgrade/rollback test | in dev |

## Global gates (all green at the latest sweep)
- `make test` exit 0; 164 Node tests pass; 5 Python NNUE trainer tests pass (in self-hosted CI since 0f22ea2); self-hosted CI green.
- core gate; differential perft 24/24; timing stress 18 runs; ponder gate;
  modular eval gate 5 OK; humanlike gate; shadow check; fuzz 120.
- CI: all historical runs completed success (latest few were queued/in progress
  at snapshot time).
