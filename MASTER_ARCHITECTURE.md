# Master Architecture

Status: `DRAFT (Phase 0)` · Owner: DeepSeek · Review: Astra (required before implementation)

## 1. Overview

Tritium is a modular hybrid chess engine. A strong conventional NNUE
alpha-beta core (inherited from Obsidian v16.0) is the protected playing
baseline. Around it are layered subsystems that add adaptive opponent
intelligence, independent training, autonomous development and cloud-first
research infrastructure.

Priorities, in order:

1. Legal move generation, tactical safety and clock reliability.
2. Low-latency live opponent analysis and safe adaptation.
3. Background work most likely to improve future live adaptation.
4. Conventional engine-strength improvements that do not weaken adaptation.
5. Database expansion, undirected self-play and non-adaptive features.

## 2. Components

### 2.1 Conventional engine core (inherited, preserved)

- Board representation: bitboards + `Piece board[64]` (`src/position.*`).
- Move generation (`src/movegen.cpp`), move encoding (`src/move.h`).
- PVS alpha-beta negamax + quiescence search + iterative deepening
  (`src/search.cpp`).
- Transposition table (`src/tt.*`), move ordering (`src/movepick.*`),
  history heuristics (`src/history.h`), LMR table, SEE (`Position::seeGe`).
- Repetition detection via Cuckoo hashing (`src/cuckoo.*`) and the search key
  stack.
- Time management (`src/timeman.cpp`), shared-hash multithreaded search
  (`src/threads.*`).
- Zobrist hashing (`src/zobrist.*`), FEN parse/emit (`Position::setToFen` /
  `toFenString`).
- NNUE evaluation (`src/nnue.*`, `src/evaluate.*`).
- Syzygy tablebase probing via Fathom (`src/fathom`).

### 2.2 Modular evaluator (Tritium target)

- Primary NNUE position evaluator (authoritative conventional score).
- Optional WDL head (calibrated win/draw/loss; never confused with centipawns).
- Optional policy / move-prior head (move ordering or bounded search guidance
  only; never illegal moves).
- Opponent-intelligence interface (identity confidence, response
  distributions, weakness estimates, uncertainty).
- Experimental evaluator adapters (enable/disable/compare/rollback).

See [EVALUATOR_ARCHITECTURE.md](EVALUATOR_ARCHITECTURE.md).

### 2.3 Opponent intelligence (human + engine)

- Persistent, versioned individual profiles (human and engine), with
  evidence, confidence and freshness.
- Response prediction with calibrated uncertainty; weakness discovery and
  validation; weakness-interaction discovery; change-point detection.
- Safe adaptive move selection within a conventional-evaluation safety margin.
- Engine opponent adaptation (identification, micro-error mining, strategy
  adaptation) as a core, high-priority capability.

### 2.4 Data and training

- Data pipeline: raw PGN / self-play / teacher analysis / synthetic positions
  with provenance, deduplication, legal-move validation and train/validation/
  test separation.
- Training register: the 45 LLM-inspired techniques
  ([TRAINING_METHODS_REGISTER.md](TRAINING_METHODS_REGISTER.md)), tiered and
  evidence-gated.
- Self-play, multi-teacher distillation, RL, meta-learning; promotion only
  after controlled benchmarks.

### 2.5 AutonomousDeveloper (separate executable)

- Repository analysis, experiment scheduling, statistical validation, model
  updates, bounded experimental source changes, build/test/benchmark,
  promotion/rollback, offline operation.

### 2.6 Cloud-first infrastructure (later)

- Managed database + object storage + task coordinator + optional volunteer
  compute + rented CPU/GPU. Local-first live play; cloud for background
  training and shared research. Never assume a physical server.

### 2.7 GUI, website, community (later)

- GUI with independent High-Adaptivity mode controls; website and optional
  volunteer/donation ecosystem; autonomous domain/infrastructure maintenance.

## 3. Invariants (non-negotiable)

1. The conventional baseline must remain playable with adaptation disabled.
2. No opponent-specific model may override a clearly superior legal move.
3. Every claimed improvement must be measured against non-adaptive and simpler
   adaptive baselines.
4. Suspected vs validated findings are always distinguished; only validated
   findings influence production.
5. Private human data stays private by default; fair-play rules are never
   bypassed.
6. Experimental and production software are separated; rollback is always
   available.

## 4. Implementation policy

- Do not write large implementation code until this document and
  [COMPONENT_INTERFACES.md](COMPONENT_INTERFACES.md) are approved.
- Extend existing modules; do not duplicate them.
- Phase 1 imports the Obsidian v16.0 baseline as the initial conventional core
  and establishes a reproducible build + correctness baseline.


## As-built status (2026-12-19)

- **Conventional core**: inherited Obsidian v16.0 NNUE + PVS alpha-beta search, unchanged; guarded by 16 C++ self-tests plus Node gates in CI.
- **Evaluator layer**: Tritium::IEvaluator (NnueEvaluator v1), wdlFromScore heuristic estimate, MaterialEvaluator fallback, versioned optional WdlTable adapter (evaluateWithWdl), UCI ModularEval option wiring the contract into search (value-equivalence gated).
- **Opponent intelligence**: private opponent profile store (atomic saves, kind separation), SEE weakness detector + game-phase analysis + interaction study, Laplace response predictor, chronological holdout evaluator, drift-aware ReplyMixture, ActiveProber, AdaptiveStrategy + shadow ranking.
- **Tooling**: chess.js differential perft, core gate, timing / ponder / modular-eval gates, UCI match harness, holdout lab, shadow lab.
- **Not started**: trained WDL/policy heads, live adaptive search integration (evidence-gated), all 45 LLM-inspired training techniques (TRAINING_METHODS_REGISTER.md, NOT STARTED), cloud training (M12+).
