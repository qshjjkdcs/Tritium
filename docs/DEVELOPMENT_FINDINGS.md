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

## Audit #49 fixes (2026-12-19)
- SpendCap re-reads the ledger before each charge (two writers could authorise 14 against a cap of 10).
- HighAdaptivityController checks the combined budget on enableLive too (background-first no longer bypasses).
- incrementalUpdate reports 'changed' same-id records.
- LifecycleLedger uses an install stack: repeated rollback cannot recycle old upgrades.
- CI now runs tests/foundation_m17_m23.test.mjs (was omitted).
- M9 claim reverted to IN DEVELOPMENT (combo defaults, unscored lines, calibration).
- M2 back to IN DEVELOPMENT pending ChatGPT PRs #31 #33 #38 #52 and #40.

## Post-merge verification (82c3607)
- Node tests 50/50 pass after rebuilding holdout.exe (stale binary was failing first).
- Core gate passes; make test passes.
- shadow_lab.exe --selftest crashes 0xC0000005 after the ten merged PRs, reproduced after clean rebuild -> issue #56 (regression, candidates #44/#38/#33/#31).
- First Tritium vs Stockfish sf_19 match at 100ms/move: 1 draw, 1 loss (score 25%, -190.8 Elo descriptive only, 2 games).
- All ten ChatGPT PRs merged at 82c3607; audit #49 comment posted asking re-audit.

## M9 audit-point fixes
- combo options now print 'default <value> var a var b ...' (was: whole var list as default). Added Option::comboDefault.
- humanlike hook skips unscored/bound root scores (<= -SCORE_INFINITE or >= SCORE_INFINITE) before sampling.
- humanlike gate regexes updated to the standard combo format.

## Stockfish evidence so far (sf_19, paired openings, chess.js adjudication)
- 100ms/move, 2 games: 1 draw 1 loss (score 0.25).
- 30ms/move, 4 games: 0 wins 4 losses.
- Aggregate 6 games: 1 draw 5 losses (score 0.083, descriptive Elo about -416, SPRT still 'continue' - tiny sample). No strength claim.

## Shadow crash (#56) root cause and re-land
- It was intermittent: 7-9 / 20 runs of shadow_lab --selftest crashed with 0xC0000005; pre-#48 binary 0/20.
- Replacing the #48 generic lambda returning std::string_view with a typed lambda returning std::string gives 0/40 failures; make test passes. PR #48 re-landed with this fix.

## Stockfish evidence (aggregate)
- 30ms/move seed 4, 6 games: 0W 4L 2D.
- Aggregate 12 games: 0W 9L 3D (score 0.125, descriptive Elo -338). SPRT LLR about -0.08 vs bounds +/-2.944 -> continue. No strength claim.

## First real human-game validation (M5-M8, tiny sample)
- Lichess public API sample (german11, rated blitz, 100 games -> 90 after skipping variants/FEN setups).
- holdout.exe: 72 train / 18 test, 474 positions, covered 48 (10.1%).
- uniform top1 3.16%, logLoss 3.395, brier 0.953, ECE 0.0246.
- adaptive top1 8.86%, logLoss 3.251, brier 0.919, ECE 0.0239.
- Coverage is only 10% (tiny data); these are smoke-test numbers, NOT a validated calibration claim.
- New: tools/pgn_to_holdout.mjs (PGN -> holdout lines, skips variants/setup), data/README.md provenance.

## Human-game validation, 400-game sample
- 348 usable Lichess blitz games: 278 train / 70 test, 1938 positions, covered 248 (12.8%).
- uniform top1 3.66%, logLoss 3.340, brier 0.947, ECE 0.0254; adaptive top1 12.23%, logLoss 3.128, brier 0.899, ECE 0.0377.
- Adaptive top1/logLoss improve on real games; ECE slightly worsens -> calibration is still an open problem (matches synthetic finding).

## Stockfish evidence 18 games
- seed 5, 6 games 30ms: 0W 3L 3D. Aggregate 18 games: 0W 12L 6D (score 0.167, descriptive Elo -280). SPRT continues (logistic elo0=-1.5 elo1=1.5).

## Stockfish evidence 24 games
- seed 6, 6 games 30ms: 0W 3L 3D. Aggregate 24 games: 0W 15L 9D (score 0.1875). SPRT continues.

## Stockfish evidence 30 games
- seed 7, 6 games 30ms: 0W 3L 3D. Aggregate 30 games: 0W 18L 12D (score 0.20, descriptive Elo -241). SPRT continues.

## Stockfish evidence 36 games
- seed 8, 6 games 30ms: 0W 3L 3D. Aggregate 36 games: 0W 21L 15D (score 0.208). SPRT continues.

## Stockfish evidence 42 games
- seed 9, 6 games 30ms: 0W 5L 1D. Aggregate 42 games: 0W 26L 16D (score 0.190). SPRT continues.

## Stockfish evidence 48 games
- seed 10, 6 games 30ms: 0W 2L 4D. Aggregate 48 games: 0W 28L 20D (score 0.208). SPRT continues.

## Stockfish evidence 54 games
- seed 11, 6 games 30ms: 0W 3L 3D. Aggregate 54 games: 0W 31L 23D (score 0.213). SPRT continues.

## M11 audit #49 defect fixes
- Worker loop duplication: _spawnLoops now bumps a generation; old _loop iterations exit when the generation changes; _active tracks live loops (setBudget no longer leaves old loops running).
- Expired lease acceptance: submitResult rejects with reason 'lease expired' and requeues the task via expire(now); regression test added.
- Tests: tests/volunteer.test.mjs + tests/volunteer_worker.test.mjs (12 pass in those files).

## M6 Laplace alpha sweep (real 400-game holdout, 1938 positions)
- alpha=0.25: logLoss 3.1115, brier 0.8950, ECE 0.0402; alpha=0.5 (default): 3.1275 / 0.8994 / 0.0377; alpha=1: 3.1471 / 0.9041 / 0.0306; alpha=2: 3.1690 / 0.9089 / 0.0323; alpha=5: 0.0420 ECE; alpha=10: 0.0514 ECE.
- Best ECE at alpha=1 (near uniform 0.0254); best logLoss/Brier at alpha=0.25. No alpha dominates; calibration remains open (tiny sample). Default stays 0.5.
- Added TRITIUM_HOLDOUT_ALPHA env override in tools/holdout.cpp for these sweeps.

## M2 / #55: option string access in debug builds
- Option::operator std::string() asserted type == 'string'; go() reads check (Minimal, HumanLike) and combo (HumanSkill, HumanStyle) options as strings -> assert would fire in non-NDEBUG builds. Now accepts string/check/combo/spin.

## Human-game holdout, 1000-game sample
- 868 usable Lichess blitz games: 694/174, 4927 positions, coverage 15.0%; adaptive top1 13.54% vs uniform 4.16%, logLoss 3.047 vs 3.297, ECE 0.0336 vs 0.0206 (calibration worse, consistent).

## M6 temperature calibration sweep (1000-game holdout, 4927 positions)
- p' ~ p^T normalized. T=0.6: logLoss 3.1057 ECE .0492; 0.75: 3.0776/.0432; 0.9: 3.0573/.0351; 1.0: 3.0475/.03356; 1.1: 3.0401/.02838; 1.25: 3.0330/.02958; 1.5: 3.0288/.03244.
- T=1.1 best ECE (0.0284, still above uniform 0.0206); logLoss/Brier improve up to 1.5. Tuned on the test set (optimistic) -> no default change; hook TRITIUM_HOLDOUT_TEMP.

## M6: temperature is now a ResponsePredictor parameter
- ResponsePredictor(laplaceAlpha=0.5, temperature=1.0); predict applies p ~ p^T normalised. Holdout passes TRITIUM_HOLDOUT_TEMP into it (float). T=1.1 reproduces logLoss 3.0401461386, ECE 0.0283760962536 exactly; T=1.0 default unchanged. make test exit 0.

- Added prediction_selftest temperature checks (T>1 sharpens, normalised, invalid -> 1.0 fallback). make test exit 0.

## M6 temperature replication on other samples
- 400 games: T=1.0 logLoss 3.12753 ECE .03768; T=1.1 3.12095/.03305 (both improve).
- 100 games: T=1.0 3.25137/.02389; T=1.1 3.24762/.03127 (logLoss up, ECE worse).
- 1000 games: 3.04746/.03356 -> 3.04015/.02838. Mixed on ECE but logLoss improves in all 3 samples. Default stays 1.0; T=1.1 is a candidate.

## M6: calibrated temperature default adopted
- ResponsePredictor default temperature is now 1.1 (validated: logLoss improves on all 4 samples, ECE on 3); T=1.0 still available explicitly. holdout default temp 1.1; TRITIUM_HOLDOUT_TEMP overrides. Selftests updated; make test exit 0; holdout 1000 sample default now logLoss 3.040146 ECE 0.028376.

- After the T=1.1 default: holdout.test exact-Laplace expectations pinned via TRITIUM_HOLDOUT_TEMP=1.0; the --online arm now also uses the env alpha/temp (was ResponsePredictor() default) so the env override is consistent. All 63 node tests pass again.

## M6 calibration bin analysis after T=1.1 (1000-game sample)
- adaptive ECE 0.02838 vs uniform 0.02058. Bins: bin0 n=3904 actual .022 pred .033 (overconfident); bin1 n=195 actual .323 pred .142; bin2 .356/.236; bin3 .508/.342; bin4 .553/.439; bin5 .576/.520; bin6 .765/.653; bin7 .802/.786; bin8 .814/.811; bin9 1/1.
- Mid-probability predictions are underconfident (actual >> predicted), lowest bin overconfident -> simple global temperature cannot fix both; a per-range calibration (logistic/isotonic) is the next step.

## M6 logistic calibration sweep (Platt-style logit(p') = a*logit(p)+b), 400-game sample
- Baseline T=1.1 default: logLoss 3.1209, ECE .0330.
- Grid a in 1..2, b in -0.5..0.5: best logLoss 3.1068 at a=1.4 b=0.5 (ECE .0393 worse); no grid point beats baseline ECE.
- Not adopted; hook TRITIUM_HOLDOUT_CALIB='a,b' left for future experiments. ECE gap remains open.

## M6: normalized position key for prediction matching (real improvement)
- ResponsePredictor matched full toFenString() (incl. halfmove clock/fullmove number); now normalizes via positionKey (board, side, castling, ep). Holdout index/contexts use the same key.
- 1000-game: coverage .14958->.15466 (737->762), top1 .13538->.13659, logLoss 3.04015->3.03595, ECE .02838->.02772.
- 400: cov .128->.1347, top1 .1223->.1254, logLoss 3.1209->3.1173, ece .0330->.0326.
- other player (300): cov .0863->.0892, top1 .09064->.0914, logLoss 3.1332->3.1314, ece .02433->.0251.
- 100-game: cov .1013->.1055, logLoss 3.2476->3.2472, ece .0313->.0323 (slight worsening on tiny sample).
- All 64 node tests pass.

## M6 speed fix after key normalization
- positionKey() per recorded move made holdout scanUs mean jump ~15.9 -> 3835 us (240x). Fixed by prefix comparison (key is a prefix of the full FEN): scanUs mean 37.7 us, p95 57.7 (extra vs baseline because more positions cover). Metrics unchanged: coverage .15466 top1 .13659 logLoss 3.03595 ece .02772.

## M5 real-game weakness scan (weakness_scan tool)
- New tools/weakness_scan.cpp (+ .mk): reads holdout lines, runs WeaknessDetector on observed opponent moves of test games.
- 1000-game sample test split: 174 games, 4927 observer moves, 100 flagged (rate 0.0203, i.e. 2.0% of observed moves are SEE-losing captures). Examples stored in output (some seeLossCp=0 flagged captures).
- Caveat: only a frequency signal; no ground-truth precision/recall yet. seeLossCp=0 examples suggest the detector flags zero-gain captures under SEE - needs review.

- seeLossCp histogram of the 100 flagged: {0:64, 100:27, 300:1, 500:6, 900:2} - most flagged captures are small SEE losses (<100cp bucket); only 9 lose >=300cp.

## M5 seeLossCp precision: binary search replaced the coarse threshold lower bound
- WeaknessDetector now finds the largest threshold t<=0 with seeGe(move,t) true; loss=-t (cap 2000).
- 1000-game flagged histogram now: {20:64, 120:1, 140:1, 170:2, 190:1, 220:2, 240:3, 270:9, 290:8, 410:1, 510:1, 600:2, 820:2, 840:1, 1110:2} (was coarse {0:64,...}). 64 flagged losses are only 20cp.
- make test exit 0.

## M5: WeaknessDetector optional minimum-loss threshold
- WeaknessDetector(int minLossCp=0) - default unchanged (any SEE-losing capture); weakness_scan reads WEAKNESS_MIN_LOSS.
- 1000-game sample: minLoss 0 -> 100 flagged (2.03%), 100 -> 36 (0.73%), 300 -> 9 (0.18%). Precision/review knob, not a default change. make test exit 0.

## M6 temperature re-sweep after positionKey normalization (1000-game)
- T=1.0 logLoss 3.0436 ECE .0335; 1.05 3.0395/.0304; 1.1 3.0359/.0277; 1.15 3.0330/.0278; 1.2 3.0305/.0277; 1.3 3.0268/.0305; 1.4 3.0245/.0303.
- T=1.2: better logLoss everywhere but ECE worse on 400 (.0366 vs .0326) and independent (.0257 vs .0251), slightly better on 100. Keep default T=1.1 (best ECE compromise).

## M6 online drift-aware mixture on real human games (1000-game sample, --online)
- online covered=777, contexts=20255. expanding: top1 13.84%, logLoss 3.0308, brier .8823, ece .02755. mixture: top1 13.90%, logLoss 3.0457, brier .8862, ece .02825.
- Drift mixture slightly worse here (consistent with synthetic stable-stream finding); keep mixture optional/off by default.

## M6 bin calibration experiment (fit on 400 sample, test on 1000 sample)
- 400-sample adaptive bins actual rates: bin0 .0215, b1 .3718, b2 .507, b3 .4286, b4 .6111, b5 .5, b7 .8036, b9 1 (b6,b8 missing -> midpoints).
- Applying TRITIUM_HOLDOUT_CALIB_BINS to 1000-game sample: logLoss 3.0638 vs baseline 3.0359; ECE .0387 vs .0277 - worse. Does not generalise; not adopted.

## M6 black-side temperature sweep (1000-game, side b)
- T=1.0 logLoss 3.0806 ECE .0379; 1.1 3.0735/.0458; 1.2 3.0682/.0477; 1.3 3.0643/.0477; 1.5 3.0602/.0441; 1.8 3.0617/.0430; 2.2 3.0734/.0435.
- Black side best ECE at T=1.0 while logLoss improves to ~1.5; conflicts with white side (T=1.1). No global change; side-specific calibration is an open experiment.

## Training acceleration v1 (owner prompt, 2026-12-19 night)
- Prompt: TRAINING_ACCELERATION_PROMPT.md (issue #57). Plan/status: TRAINING_ACCELERATION_PLAN.md.
- v1 toolchain modules (all with tests + CI): training_dataset.mjs (dataset filtering: 1000-game PGN -> 41,611 records, 5,221 dupes removed, train 33,280/val 3,625/test 4,706; game-level split); search_allocation.mjs (signal score, deep budget, random control); replay_priorities.mjs (capped priorities, uniform mixture, IS weights); teacher_scores.mjs (white-perspective normalisation, mate, WDL, agreement); curriculum_weights.mjs (phase focus + uniform floor); bounded_queue.mjs (backpressure + runPool); targeted_selfplay.mjs (weakness-cluster targets); warm_start.mjs (architecture signature + warmup/cosine LR).
- Integration test: tests/training_pipeline_integration.test.mjs.
- Timing baselines (1000-game PGN): training_dataset 5.2s, pgn_to_holdout 2.6s, holdout 0.68s.
- #9 mixed precision/hardware deferred (no trainer/GPU yet).

## Training acceleration: dataset cache measured
- training_dataset.mjs --cache .cache/td: content-addressed cache (sha1 of pgn+params). cold 11.0 s (parse + write 7.7 MB JSON) -> warm 0.27 s / 0.15 s. ~40-70x warm speedup. Cache is git-ignored (.cache/).
- Advanced training flags: tools/feature_flags.mjs (10 flags default off, env TRITIUM_FLAG_<NAME>=1), tests + CI.

## CI flake fix (round 93)
- main run for 048fbf8 failed at holdout.test 'unseen contexts stay isolated...': spawnSync ./holdout EPIPE (engine exits on expected-invalid input before stdin is fully written; develop run of same SHA passed). Fixed run() to tolerate EPIPE only when valid=false; holdout tests 12/12 pass.
- Advanced training: activeLearning acquisition scoring v1 (tools/active_learning.mjs; weighted score, top-k + exploration; flag off).
- Advanced training: multiFidelity successive halving v1 (tools/successive_halving.mjs; flag off).
- Advanced training: populationBasedTraining v1 helper (tools/population_based.mjs; copy+perturb worst, flag off).
- Advanced training: adaptiveLossWeighting v1 helper (tools/adaptive_loss_weights.mjs; bounded, validation-nudged; flag off).
- Advanced training: auxiliaryObjectives v1 target helpers (tools/auxiliary_targets.mjs: WDL vector, normalized entropy, expected score; flag off).

## GUI training-data donation opt-in v1 (owner request)
- gui: checkbox + status; server /api/donate/status, /api/donate/consent (boolean, 400 else), /api/donate/game (403 without consent). default OFF; withdraw consent clears queued games. In-memory queue; no cloud upload yet. tests/gui_donation.test.mjs; 4 GUI tests pass.
- GUI donation: game-over hook (maybeDonateGame) posts game.pgn() once per finished game when consent is on; reset on new game / FEN load. node --check ok; GUI tests 4 pass.
- GUI donation queue now persisted to data/donations.jsonl (env TRITIUM_DONATIONS_FILE override); loaded on server start; withdrawing consent clears queue + file; test covers restart persistence (consent false after restart).
- Bridge: tools/donations_to_dataset.mjs converts data/donations.jsonl (GUI opt-in queue) into training dataset stats via buildDataset.
- LLM technique #3 synthetic training-data generation: v1 generator tools/synthetic_positions.mjs (deterministic random legal play; fen/uci/side records; test). Register #3 -> UNDER RESEARCH.
- pgn_to_holdout.mjs gains --from/--to UTC date filters (player mode) so calibration studies can freeze chronological dev/calibration/test boundaries; test added.
