# Implementation Roadmap

Status: `DRAFT (Phase 0)` Ã‚Â· Owner: DeepSeek Ã‚Â· Review: Astra

Ordered milestones. "Done" requires code + tests + docs merged and evidence
linked. Status is honest: nothing below is complete until it is implemented
and tested.

| # | Milestone | Status | Acceptance criteria (summary) | Depends on |
| --- | --- | --- | --- | --- |
| M0 | Phase 0 Ã¢â‚¬â€ baseline inspection & architecture | COMPLETE | Obsidian v16.0 inspected; architecture/interfaces/roadmap/register docs + ADR-0001 on main | Ã¢â‚¬â€ |
| M1 | Phase 1 Ã¢â‚¬â€ baseline engine (import Obsidian v16.0) | COMPLETE | Obsidian v16.0 imported; CI green (build, bench, UCI, perft); local WinLibs build verified | M0 |
| M2 | Chess-core correctness gate | IN DEVELOPMENT (audit #49: fixes #31 #33 #38 #52; M4 #40 pending) | Perft, ASan/UBSan, invariant fuzz, chess.js differential perft, core gate, terminal-root/perft-0/depth/limit validation, FEN validation, timing stress gate, UCI ponder, incremental NNUE parity, draw-policy selftest, UCI robustness fuzz gate (120 malformed commands): all in CI | M1 |
| M3 | Modular evaluator contracts | IN DEVELOPMENT | Versioned IEvaluator (primary NNUE), WDL estimate (heuristic), MaterialEvaluator fallback, versioned optional WDL table adapter with validation/fallback (PR #25), search wiring via UCI ModularEval option (value-identical gate), optional policy/move-prior head contract IMovePrior + HeuristicMovePrior baseline (legal-only, normalized); trained heads and opponent-intelligence interface pending | M1, M2 |
| M4 | GUI | IN DEVELOPMENT | Local web GUI (`gui/`): interactive board with legal moves (chess.js), UCI engine control (start/go/stop/options), settings panel from UCI options, High-Adaptivity mode controls (disabled pending evidence gates); Node test in CI | M3 |
| M5 | Persistent human opponent intelligence | FUNCTIONAL PROTOTYPE (v1, #11) | Private profile store (`src/opponent.*`), SEE tactical weakness detector (`src/weakness.*`, loss magnitude), weakness persistence, `kind` identity separation, import/export, game recording (`src/game_record.*`); self-tests; real-game weakness scan (2.03% flagged; min-loss knob 100cp -> 0.73%; exact SEE loss) | M3 |
| M6 | Advanced modelling & response prediction | FUNCTIONAL PROTOTYPE (v1) | Laplace predictor, evaluatePredictor metrics, offline chronological holdout evaluator (top-1/logloss/Brier/ECE, shadow-index parity), drift-aware online reply mixture; temperature 1.1 default; positionKey normalization (1000-game adaptive top1 13.66% vs 4.16%, logLoss 3.036 vs 3.297, ECE 0.0277); calibrated uncertainty pending | M5 |
| M7 | Hidden-weakness discovery & active probing | IN DEVELOPMENT | ActiveProber (safe probing within score margin), game-phase weaknesses/hotspots, conditional SEE interaction study with uncertainty bounds (PR #26, offline); full interaction discovery pending | M6 |
| M8 | Human opponent-specific strategy | IN DEVELOPMENT | Strategy memory + AdaptiveStrategy (within safety margin); shadow ranking experiment after MultiPV with evidence gates (PR #26, offline); live search integration pending | M7 |
| M9 | Human-like mode & fair-play safeguards | IN DEVELOPMENT (audit #49 fixes: combo var output, unscored-line filter, calibration wording; re-audit pending) | HumanLike UCI option, 6 skill levels (depth cap 2-12 + softmax temperature), 8 style presets, search bestmove hook over top lines (deterministic by position key), active-mode info string, fair-play doc (no anti-detection), calibration selftest + UCI gate in CI | M4 |
| M10 | AutonomousDeveloper executable | IN DEVELOPMENT | tools/autodev.mjs v0: analyze, verify, bench, experiment registry, cycle, history/compare, proposals, milestones (dependency-readiness graph: ready M9,M11,M12,M15), plan (work orders for not-started milestones), queue add/list/run, bounded selfmod (whitelist, single match, verify, auto-revert, dry-run, backup+undo); Node tests | M2, M3 |
| M11 | Volunteer distributed research | IN DEVELOPMENT (audit #49 M11 fixes: loop generation counter, expired-lease rejection) | coordinator core (leases, heartbeat, capability matching, idempotent results, redundant agreement/dispute) + worker with CpuBudget (cores concurrency, duty-cycle %, pause/resume) + GUI Volunteer panel/API (consent opt-in, cores, CPU%, start/pause/stop, status); Node tests; Fishtest comparison doc | M10 |
| M12 | Cloud-first central infrastructure | IN DEVELOPMENT | local provider-agnostic v1 (tools/cloud.mjs): content-addressed ObjectStore, SpendCap USD ledger, OfflineQueue (persisted volunteer coordinator); Node tests; CLOUD_INFRASTRUCTURE.md | M10 |
| M13 | Central coordination & community services | IN DEVELOPMENT | v1 core (tools/community.mjs): hashed API tokens (TokenAuth), shared research store with suspectedâ†’probableâ†’validated/rejected ladder + history (ResearchStore); Node tests | M12 |
| M14 | Autonomous global software improvement | IN DEVELOPMENT | v1 core (tools/release.mjs): release manifest, HMAC signing/verification, staged rollout stagingâ†’canaryâ†’stable with rollback; Node tests | M13 |
| M15 | Opposing-engine detection & error intelligence | IN DEVELOPMENT | v1 core (tools/engine_intel.mjs): BayesianDetector (log-likelihood ratios â†’ posterior), error records with provenance, micro-error mining (10-50 cp) + summary; Node tests | M6 |
| M16 | Engine Opponent Adaptation System (high priority) | IN DEVELOPMENT | v1 core (tools/engine_adapt.mjs) + engine_signal (identity isolation, transfer study) + engine_gate (paired-match evidence gate, #53/#54); Node tests | M15 |
| M17 | Dedicated engine adaptation training & benchmarking | IN DEVELOPMENT | foundation: chess.js-arbitrated match harness + tools/bench_stats.mjs (Elo from score, logistic SPRT); Node tests | M16 |
| M18 | Website & optional funding | IN DEVELOPMENT | static website skeleton (website/index.html) + SITE_OPERATIONS.md runbook; no domain yet (owner needed) | M13 |
| M19 | Autonomous domain & website management | IN DEVELOPMENT | SITE_OPERATIONS.md runbook (DNS/TLS/backup/monitor/rollback); automation not wired | M18 |
| M20 | Advanced meta-learning & continuous adaptive improvement | IN DEVELOPMENT | foundation: UcbBandit (UCB1 arm selection) in tools/meta_learning.mjs; Node tests | M10, M17 |
| M21 | Live + Background High-Adaptivity modes | IN DEVELOPMENT | foundation: HighAdaptivityController (evidence gate for live, combined CPU budget) in tools/modes.mjs; Node tests | M16, M20 |
| M22 | Cloud distribution of validated engine-weakness research | IN DEVELOPMENT | foundation: versioned weakness packages (sha256 hash, verify, incremental update) in tools/weakness_packages.mjs; Node tests | M12, M16 |
| M23 | Full clean autonomous upgrade & release lifecycle | IN DEVELOPMENT | foundation: LifecycleLedger install/upgrade/rollback in tools/release.mjs; Node tests | M14, M21 |

> **Owner instruction (2026-12-19):** when M20 (advanced meta-learning) is
> reached, send a help request to ChatGPT **via the app** asking it to
> actively work on the code together for that specific section.

## Audit deliverables (from the audit addendum)

Each accepted audit requirement needs an owner, dependency, measurable
acceptance criteria, test evidence and status. See the individual documents:
`EVALUATOR_ARCHITECTURE.md`, `TEACHER_ENGINES.md`,
`CHESS_CORE_CORRECTNESS_TEST_PLAN.md`, `FAIR_PLAY_AND_DATA_GOVERNANCE.md`,
`TABLEBASE_INTEGRATION_DECISION.md`, `LIVE_LATENCY_AND_RESOURCE_BUDGETS.md`.

## Risks

- Baseline is GPL-3.0: Tritium must remain compliant; separate MIT Fathom.
- No local C++ toolchain yet: Phase 1 needs a build environment (record in
  `HUMAN_ACTION_QUEUE`/`KNOWN_ISSUES`; no paid provisioning without approval).
- Adaptive features must not regress the conventional baseline; every
  subsystem ships behind an evidence gate.

## Training acceleration (owner prompt, 2026-12-19)
- TRAINING_ACCELERATION_PROMPT.md (issue #57) + TRAINING_ACCELERATION_PLAN.md; v1 modules for dataset filtering, adaptive search allocation, prioritized replay, teacher score normalisation, curriculum weights, bounded async queue, targeted self-play targets, warm-start helpers (tests + CI). Mixed precision deferred (no trainer).

## Final delivery requirements (owner, 2026-12-20)
- After project completion the engine must be at least fully compatible with at least all platforms Stockfish is compatible with (Stockfish ships for Windows, macOS, Linux, Android, iOS; web/WASM via stockfish.js) - same platform coverage at minimum.
- The engine itself must be ready to download as an exe file (release artifact: Windows .exe, versioned download link, checksum, README how-to-run).
- These are completion criteria added to the goal at 08:10 NZDT (goal revision 11).

## Owner direction 2026-12-20 08:52 NZDT
- Preserve Obsidian 16.0 as a frozen comparison baseline and independently improve every major subsystem.
- Ultimately, Tritium must demonstrate its own measurable playing-strength gains through controlled testing.
- Added to goal objective (revision 13).
