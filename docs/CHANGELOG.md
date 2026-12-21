# Changelog

## 2026-12-21 — v0.1.37 to v0.1.46 (Xenon, net89, synthwave homes, plugins page)
- v0.1.37: Xenon standalone sub-engine home (red theme) + upstream net89perm.bin embedded network.
- v0.1.38: Xenon synthwave mark (neon glow, cyan/magenta fringe, wobbling circumference).
- v0.1.39: Xenon Mode UCI option (Normal/Boost/Maximum), attachment gate, compliance clamps.
- v0.1.40: first bounded Xenon burst (unstable search -> 1.5x/2.0x optimum, maxTime bound).
- v0.1.41: Xenon Mode persisted in tritium-settings.txt. v0.1.42: Tritium synthwave ring+bright eyes, cyan/purple ribbon wave, Xenon subtitle "FOR TRITIUM".
- v0.1.43: Xenon live-game burst analyser (eval swing/instability/close game). v0.1.44: Xenon.exe entry point.
- v0.1.45: Xenon no popup after attach, Settings placeholder (replaces Run check for Xenon), white rounded taskbar icon. v0.1.46: no Setup popup for ALL sub-engines; Settings link everywhere.
- Repo layout (owner): main = source-only core Tritium; sub-engines on branches (deuterium, xenon, protium, helium, beryllium, boron, argon); builds only on GitHub Releases (Latest v0.1.46) with version-suffixed exe assets; main stripped of sub-engines; docs/REPO_LAYOUT_2026-12-21.md, docs/SUBENGINE_EXTRACTION_PLAN.md.
- Evidence: Obsidian16 baseline frozen; 40g 100ms tie (50%) then net89 80g 51.25% (ns); Xenon burst pilot NEGATIVE (0W 96D 4L, -13.9 Elo) -> default Normal, do not promote.

## 2026-12-20 evening - GUI v2, icons, Deuterium attach GUI (v0.1.6 - v0.1.14)
- Settings-app redesign of the native GUI (sidebar pages, no board, Inter font, DPI, dark/light, Elo slider drag).
- Smiley app icon (dark/light, rounded tile, padded face, opaque backgrounds) with theme swap.
- Borderless window, in-app title bar with thin min/max/close, DWM border removed.
- Deuterium attach GUI: Tritium.exe --deuterium or Deuterium.exe (Attach / Unattach, state next to exe).
- Releases v0.1.6..v0.1.14 versioned assets. Details: docs/GUI_V2.md.

## Unreleased — 2026-12-20 (later)
- Single-file exe: the web GUI (index/app/style/position/server + tools deps + chess.js) is embedded via generated src/gui_bundle.cpp and extracted to a temp folder when no gui/ folder is beside the exe. 
- GUI: new Plugins section (api/plugins lists plugins/*, Deuterium shown) and rounded corners.

## Unreleased — 2026-12-20
- Tritium.exe now doubles as a GUI launcher: double-click (no args, console stdin) or `Tritium.exe --gui` starts the local web GUI server and opens the browser; piped-stdin UCI usage is unchanged. `gui/server.mjs --open` option; tests/gui_launch.test.mjs.

All notable changes to Tritium are recorded here, newest first.

## [Unreleased] — Milestones M2–M8

### Added
- M2: perft + ASan/UBSan + position-invariant fuzz; chess.js differential perft
  (fixed + random positions); core gate (depth-2 move breakdown, special moves,
  interactive UCI); FEN validation (isValidFen, UCI rejects malformed FEN);
  UCI limit/depth validation; timing stress gate; UCI ponder/ponderhit/stop;
  incremental NNUE accumulator parity test.
- M3: versioned IEvaluator contract (NnueEvaluator), WDL estimate
  (wdlFromScore), MaterialEvaluator fallback, versioned optional WDL table
  adapter (evaluateWithWdl, WdlTable, WdlPolicy, EvaluatorKind).
- M5: opponent profile store, SEE tactical weakness detector, weakness
  persistence, identity kind, import/export, game recording, atomic saves.
- M6: Laplace-smoothed response predictor, evaluatePredictor metrics,
  chronological holdout evaluator with calibration metrics, drift-aware
  reply mixture (offline).
- M7: ActiveProber (safe probing within score margin), game-phase weakness
  analysis/hotspots, conditional SEE interaction study.
- M8: strategy memory (StrategyRecord), AdaptiveStrategy within safety margin,
  shadow ranking experiment after MultiPV.
- Tooling: UCI match harness (chess.js arbitration), holdout tools, shadow lab,
  timing/ponder/core gates.

### Fixed
- Evaluator Black-to-move sign (white-perspective boundary), zero-time perft
  crash, UCI parser accepting illegal king moves, terminal-root crashes,
  malformed FEN/limit handling, profile path traversal, forced-score
  displacement in probe/strategy, strategy precision loss, header-dependency
  rebuilds, plus review fixes from independent audits.


## [Unreleased] — Phase 0

### Changed
- Rebranded the engine identity from "Obsidian" to "Tritium" (UCI `id name`,
  banner, executable name, version `0.1.0`), preserving upstream attribution.

### Added
- Inspected the Obsidian v16.0 upstream baseline (tag `v16.0`, commit
  `2838ce52c1a3f997cb1175b360cd8c6b2ae6791c`, GPL-3.0).
- Added the Phase 0 living documents: architecture, interfaces, roadmap,
  agent assignments, agent communication, training-methods register, identity
  and provenance, evaluator architecture, and the audit deliverables.

## [0.0.0] — 2026-12-19

- Initial repository scaffolding (`.gitignore`, `README.md`), branch model
  (`main` protected, `develop` integration, `feature/*`, `experiment/*`,
  `fix/*`).


## [Unreleased] — Milestones M9–M23 foundations

- M9 human-like mode: 6 skill levels, 8 style presets, UCI options,
  calibration selftest + UCI gate. Complete (pending audit).
- M4 GUI: local web GUI (board, engine control, settings, volunteer panel,
  promotion picker).
- M10 AutonomousDeveloper: analyze / verify / bench / experiment / cycle /
  history / compare / proposals / milestones / plan / queue / selfmod + undo.
- M11 volunteer: coordinator, worker + CpuBudget, GUI panel + API.
- M12 cloud: ObjectStore, SpendCap, OfflineQueue.
- M13 tokens + research store; M14 manifest signing + rollout;
  M15 Bayesian engine detection + error intel; M16 engine profile store.
- M17 bench stats (Elo, SPRT); M18/M19 website skeleton + site ops;
  M20 UCB bandit; M21 high-adaptivity mode controller; M22 weakness
  packages; M23 lifecycle ledger.
- UCI eval now also prints the heuristic WDL estimate (White perspective).

### Post-audit fixes and validation (2026-12-19 night)

- M11: worker loop duplication on setBudget fixed (generation counter); expired-lease
  results are rejected and the task requeued.
- M9: UCI combo options print standard default/var fields; humanlike hook skips
  unscored root lines; calibration wording clarified (synthetic spread only).
- M2/#55: Option::operator std::string() accepts check/combo/spin options
  (debug-build assert fix).
- #48 (M7 replication) re-landed with the shadow_lab intermittent crash fixed
  (string_view lambda -> std::string).
- M16 PRs #53/#54 merged: engine identity isolation, signal transfer study,
  paired-match evidence gate.
- Real human-game validation: 1000-game Lichess sample, 868 usable, coverage 15%,
  adaptive top-1 13.5% vs uniform 4.2%, logLoss 3.047 vs 3.297 (ECE worse).
- Stockfish sf_19 baseline: 54 games, 0W 31L 23D (SPRT continue).
- Added tools/pgn_to_holdout.mjs, EVIDENCE_LOG.md, TRITIUM_HOLDOUT_ALPHA hook.

### Added: Tritium 200 comparison baseline (baseline200/)
- A weak (~200-Elo class) UCI engine playing uniformly random legal moves (vendored chess.js rules, no search/evaluation).
- Node.js ESM engine + Windows (tritium200.cmd) and macOS/Linux (tritium200.sh) launchers + README.
- tests/baseline200.test.mjs: UCI handshake, legal moves on startpos/FEN/promotion, checkmate -> bestmove 0000; CI step.

### M6 calibration default adopted
- ResponsePredictor default temperature is now 1.1 (validated: logLoss improved on all 4 human-game samples; ECE on 3). T=1.0 still available explicitly; TRITIUM_HOLDOUT_TEMP overrides. Predicted-probability calibration remains an open issue (ECE still above uniform prior).

### Training acceleration v1 (owner prompt)
- New modules + tests (CI): training_dataset.mjs, search_allocation.mjs, replay_priorities.mjs, teacher_scores.mjs, curriculum_weights.mjs, bounded_queue.mjs, targeted_selfplay.mjs, warm_start.mjs; integration test.
- TRAINING_ACCELERATION_PROMPT.md, TRAINING_ACCELERATION_PLAN.md; dataset filtering on 1000-game PGN -> 41,611 records (5,221 duplicates removed); timing baselines recorded.
- training_dataset.mjs: --cache (content-addressed) — cold 11.0s -> warm ~0.2s (7.7MB cache), verified.
- GUI training-data sharing opt-in (owner request): setup toggle in gui/index.html + /api/donate/{status,consent,game}; default off, explicit consent, withdraw drops queue; in-memory only for now; tests/CI.
- GUI donation: finished engine-vs-human games are auto-queued (POST /api/donate/game) only when the opt-in consent is on; once per game.

### Overnight additions (after the training-acceleration prompt)
- Training acceleration v1: training_dataset (canonical keys, dedupe, game-level split, --cache cold 11.0s -> warm ~0.2s),
  search_allocation, replay_priorities, teacher_scores, curriculum_weights, bounded_queue, targeted_selfplay,
  warm_start, feature_flags, active_learning, successive_halving, population_based, adaptive_loss_weights,
  auxiliary_targets; integration test; plan + baselines.
- GUI training-data opt-in: toggle + /api/donate/{status,consent,game}; finished games auto-queued once
  when consent is on; queue persisted (data/donations.jsonl, git-ignored); withdrawal clears it;
  donations_to_dataset bridge; tests + CI.
- CI flake fix: EPIPE tolerated for expected-failure holdout test input.
- synthetic_positions.mjs: deterministic random legal-play training-position generator (LLM technique #3 v1; register #3 UNDER RESEARCH).

### 2026-12-20 additions
- PR #74: frozen isotonic calibration study (spent Lichess Jan 2013 data) - logLoss better, ECE worse than uniform; no promotion; BENCHMARKS/M6_ISOTONIC.md + PAIRED_ELO.md.
- PR #75: Elo tournament controller + registered 100-game time-allocation pilot - new 4W 89D 7L, -10.43 Elo (95% CI -31.35..+10.43); keep old; BENCHMARKS/clock_pilot/.
- PR #76: fresh M6 account-disjoint transfer plan (2014 windows; design only).
- PR #67/#72/#73: M5/M6 explicit target + training cutoff; M7/M8 baseline move + objective cost; local synthetic-teacher capacity measurement.
- New owner requirements: platform parity with Stockfish + downloadable exe (PLATFORM_SUPPORT.md); Obsidian 16.0 frozen comparison baseline + measurable strength gains through controlled testing (BENCHMARKS/OBSIDIAN_BASELINE.md).
- CI: push trigger reduced to main only; GitHub Actions billing block recorded (owner action needed).
- Training-technique v1 helpers added 2026-12-20: adversarialSelfPlay, continualLearning, quantizationAwareTraining, metaLearning opponent curriculum, targetedSearchControl; LLM techniques #42 Best-of-N, #43 Search-augmented reasoning, #44 Verifier-guided, #45 Iterative generate-evaluate-update (all UNDER RESEARCH/off by default).

## 2026-12-20 18:40 — native desktop GUI
- ChatGPT's native Win32 GUI (src/native_gui.cpp) merged: double-click/--gui opens a native Tritium board window (Play White/Black, Undo, Flip, Copy PGN, Feedback, Target Elo slider).
- Restyled to an En Croissant-like look: neutral near-black chrome, slate board, teal accent, rounded cards, dark title bar, dark edit control.
- tests/gui_launch now checks the native window ('Tritium | Your move') instead of the removed HTTP server on --gui.
