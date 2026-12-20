# Milestone foundation â€” where all 24 milestones stand

Status mirrors `IMPLEMENTATION_ROADMAP.md` after the M0â€“M16 work. This is the
"foundation" layer: what exists and the smallest next step for each.

| ID | Milestone | Status | Foundation (exists) | Next smallest step |
|---|---|---|---|---|
| M0 | Phase 0 architecture & docs | COMPLETE | 18 living docs, ADR-0001 | audit only |
| M1 | Baseline import (Obsidian 16.0) | COMPLETE | imported, CI green | â€” |
| M2 | Chess-core correctness gate | COMPLETE (pending audit) | perft, ASan/UBSan, fuzz, differential, core gate, FEN/limit validation, timing, ponder, fuzz gate, NNUE parity, draw tests | independent audit |
| M3 | Modular evaluator contracts | IN DEVELOPMENT | IEvaluator, WDL heuristic, MaterialEvaluator, WDL adapter, ModularEval wiring, IMovePrior + heuristic prior | trained WDL/policy heads (needs training stack) |
| M4 | GUI | IN DEVELOPMENT | local web GUI: board, engine control, settings, volunteer panel, promotion picker | polish (drag&drop, analysis view, persistence) |
| M5 | Opponent intelligence | FUNCTIONAL PROTOTYPE | profile store (atomic), SEE weakness detector, game recording | real-game validation |
| M6 | Response prediction | FUNCTIONAL PROTOTYPE | Laplace predictor + temperature parameter, holdout evaluator, drift mixture; real-data holdout: adaptive top1 13.5% vs uniform 4.2% (868 games, coverage 15%), ECE gap open | honest calibration split, more data |
| M7 | Hidden weakness + probing | IN DEVELOPMENT | ActiveProber, phase weakness analysis, interaction study | full interaction discovery |
| M8 | Human opponent strategy | IN DEVELOPMENT | StrategyRecord memory, AdaptiveStrategy, shadow ranking | evidence-gated live integration |
| M9 | Human-like mode & fair-play | COMPLETE (pending audit) | humanlike module + UCI options + gate + calibration | independent audit |
| M10 | AutonomousDeveloper | IN DEVELOPMENT | autodev CLI (analyze/verify/bench/experiment/cycle/queue/plan/selfmod) | run experiments on real candidates |
| M11 | Volunteer distributed research | IN DEVELOPMENT | coordinator core, worker + CpuBudget, GUI volunteer panel; audit #49 fixes: loop generation counter, expired-lease rejection | real task kinds, signing, sandbox |
| M12 | Cloud-first infrastructure | IN DEVELOPMENT | ObjectStore, SpendCap ledger, OfflineQueue | managed DB adapter, real budget |
| M13 | Coordination & community services | IN DEVELOPMENT | TokenAuth, ResearchStore status ladder | HTTP API, task coordination |
| M14 | Autonomous global improvement | IN DEVELOPMENT | manifest HMAC signing, Rollout state machine | artifact hashing, update channel |
| M15 | Engine detection & error intelligence | IN DEVELOPMENT | BayesianDetector, error records, micro-error mining | evidence from real engine matches |
| M16 | Engine Opponent Adaptation System | IN DEVELOPMENT | version-keyed EngineProfileStore, adaptationSummary; engine_signal (identity isolation, transfer study) + engine_gate (paired-match evidence gate) via #53/#54 | engine-specific strategy signals |
| M17 | Engine adaptation training & benchmarking | IN DEVELOPMENT | seed: chess.js-arbitrated UCI match harness (tools/uci_match.mjs) | Stockfish matches, SPRT |
| M18 | Website & optional funding | IN DEVELOPMENT | â€” | needs domain (owner) |
| M19 | Autonomous domain/website management | IN DEVELOPMENT | â€” | after M18 |
| M20 | Advanced meta-learning | IN DEVELOPMENT | â€” | after M10, M17; request ChatGPT co-work via app |
| M21 | Live + Background High-Adaptivity | IN DEVELOPMENT | â€” | after M16, M20 |
| M22 | Cloud distribution of weakness research | IN DEVELOPMENT | â€” | after M12, M16 |
| M23 | Clean autonomous upgrade lifecycle | IN DEVELOPMENT | â€” | after M14, M21 |

## How the foundation is meant to grow

1. Every milestone has a written target (roadmap) and, where started, code +
   tests + CI coverage.
2. `node tools/autodev.mjs plan` lists the next actionable milestones
   (dependency-ready) and in-progress ones.
3. Improvements must pass the gates (`make test`, Node gates in CI) and stay
   evidence-gated; prototypes are not claimed as validated.

## What the owner is needed for

- **M18 (domain / website)** â€” a domain name is needed only when the site is
  to be published.
- **Training compute (M17 / LLM techniques)** â€” cloud servers are needed for
  real NNUE/WDL/policy training; not yet (no training pipeline run needs
  them so far).

## Later additions (2026-12-19 night)
- Training acceleration v1 (owner prompt TRAINING_ACCELERATION_PROMPT.md / issue #57): dataset filtering + cache, adaptive search allocation, prioritized replay, teacher normalisation, curriculum weights, async bounded queue, targeted self-play, warm-start helpers, advanced flags + active learning/successive halving/PBT/loss weighting/auxiliary targets (see TRAINING_ACCELERATION_PLAN.md).
- GUI training-data donation opt-in (owner request): setup checkbox default off, /api/donate/{status,consent,game}, finished games queued once with consent, persisted data/donations.jsonl, withdraw clears; donations_to_dataset bridge (FAIR_PLAY_AND_DATA_GOVERNANCE.md).
