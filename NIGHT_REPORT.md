# Night work summary (2026-12-19 evening -> 20)

Condensed digest of the autonomous stretch after the audit/PR integrations.

## Code fixes landed
- **Shadow crash (#56)**: intermittent 0xC0000005 (7-9/20 runs) caused by a
  generic lambda returning `std::string_view` in #48's selftest; typed lambda
  returning `std::string` -> 0/40 failures. #48 (M7 replication) re-landed
  (`507d493`), docs `94a6737`.
- **M11 audit #49**: worker loop duplication on setBudget (generation counter),
  expired-lease results rejected and task requeued (`700b795`).
- **M9 audit #49**: UCI combo options now print standard `default ... var ...`;
  humanlike hook skips unscored/bound root lines; calibration wording
  clarified as synthetic-spread only (`29b0fd1`, doc update).
- **M2/#55**: `Option::operator std::string()` now accepts check/combo/spin
  options (debug assert), validated with an assertions-enabled build (`1a3de0c`).
- **M10 autodev**: added `modular` and `shadow` experiments + usage text
  (`54bbd23`, `e63edb0`).
- **M6**: Laplace alpha sweep hook; temperature parameter on
  `ResponsePredictor(alpha, temperature)`; `TRITIUM_HOLDOUT_TEMP`; selftest
  coverage (`eb17025`, `748361c`, `b423a74`, `ff335ac`).
- **Docs**: EVIDENCE_LOG.md, FINDINGS_BULLETS.md, DEVELOPMENT_FINDINGS updates,
  README refresh + doc index, roadmap rows, CHANGELOG post-audit section,
  issue housekeeping (closed 13 resolved audit issues; #56 closed).

## Validation evidence
- Gates: `make test` exit 0; 62 Node tests pass; shadow-check OK; core gate OK;
  differential perft 24/24; timing stress 18 OK; ponder/modular/humanlike gates
  OK; fuzz 120 malformed commands OK.
- **Stockfish sf_19 baseline** (paired openings, chess.js adjudication,
  30 ms/move unless noted): 54 games -> 0W 31L 23D, score 0.213, descriptive
  Elo ~ -227; SPRT LLR -0.268 (bounds +/-2.944) -> continue. Details:
  EVIDENCE_LOG.md.
- **Real human games** (Lichess public blitz sample, one account):
  - 1000-game sample: 868 usable, 694/174 train/test, 4927 positions,
    coverage 15.0%; uniform top1 4.16% / logLoss 3.297 / ECE 0.0206;
    adaptive top1 13.54% / logLoss 3.047 / ECE 0.0336.
  - 400-game and 100-game samples confirm the same trend.
  - Calibration is still open: alpha and temperature sweeps (T=1.1 best ECE on
    the larger samples; logLoss improves in all three) did not fully close the
    ECE gap vs the uniform prior. Defaults unchanged.
- **M16**: PRs #53 (engine identity isolation / signal study) and #54
  (paired-match evidence gate) merged; 60 node tests passed at merge.

## Still waiting / next
- Scheduled app message to ChatGPT at 2026-12-20 01:03 NZDT (co-worker,
  especially opponent-modelling M5-M8/M16).
- Re-audit by ChatGPT of the audit-#49 fixes (comment posted).
- M2/M9 remain IN DEVELOPMENT pending re-audit.
- Larger real-data validation / honest calibration split; more Stockfish SPRT
  games if wanted.

## LLM training techniques (priority after ChatGPT returns)
- Register: TRAINING_METHODS_REGISTER.md - 45 techniques, all NOT STARTED (DRAFT phase 0).
- Plan: at 01:03 NZDT send ChatGPT the app message; co-work on a first-stage dependency graph and the easiest technique (synthetic data generation / rejection sampling candidates) - no training pipeline exists yet (M17).
- No technique may be marked IMPLEMENTED/VALIDATED on a placeholder.

## Late additions (rounds 31-37)
- autodev: history gate experiment added and verified (history passed=True).
- M6 temperature: independent-player sample (300 games, DrNykterstein): T=1.1 logLoss 3.13324 vs 3.13861, ECE 0.024332 vs 0.024401 - small consistent gain; defaults stay 1.0.
- Strength estimate with CI recorded (54 games: -227 Elo relative; 95% CI about -375..-129; absolute 3000-3300 ballpark only).
- KNOWN_ISSUES: K3 updated with the baseline; K6 calibration gap, K7 re-audit pending, K8 LLM techniques not started added.
- LLM training techniques register: 45 methods, all NOT STARTED.

## Meaningful M5/M6 improvements (late stretch)
- M6: adopted validated temperature T=1.1 as ResponsePredictor default (logLoss up on 4 human samples; ECE on 3).
- M6: positionKey normalization (halfmove/fullmove counters dropped) -> coverage 14.96%->15.47%, top1 13.54%->13.66%, logLoss 3.040->3.036, ECE .0284->.0277 (1000-game).
- M6: prefix-compare fix after normalization (scan 3835us -> 37.7us; was a 240x regression).
- M5: weakness_scan real-game tool; 2.03% of observed human moves flagged (1000-game test split), consistent 1.8-2.5% across samples.
- M5: precise seeLossCp via binary search (histogram 20cp:64 .. 1110cp:2); optional min-loss threshold (100cp -> 0.73% flagged).
- Tests: 65 node tests; new prediction/normalization/weakness selftests; weakness_scan CI fixture; make test exit 0.
- Negative results kept: alpha sweep, logistic calibration, bin calibration from 400 -> 1000, drift mixture on real data (do not generalise).

## Late additions: training acceleration + GUI donation (rounds 80-136)
- Owner prompt TRAINING_ACCELERATION_PROMPT.md / issue #57; plan in TRAINING_ACCELERATION_PLAN.md; v1 modules: training_dataset (+cache 11s->0.2s), search_allocation, replay_priorities, teacher_scores, curriculum_weights, bounded_queue, targeted_selfplay, warm_start, feature_flags, active_learning, successive_halving, population_based, adaptive_loss_weights, auxiliary_targets.
- GUI training-data donation opt-in (owner request): toggle default off, /api/donate/status|consent|game, finished games queued once when consent on, persisted data/donations.jsonl, withdraw clears, donations_to_dataset bridge.
- 92 node tests pass; CI queue green where completed. Scheduled: 01:03 ChatGPT app message; 07:00 cooldown follow-up.

## Read this first in the morning
1. NIGHT_REPORT.md (this file) -> what changed, evidence, pending.
2. VALIDATION_MATRIX.md - per-milestone validation evidence.
3. EVIDENCE_LOG.md - numbers (matches, holdout, gates).
4. TRAINING_ACCELERATION_PLAN.md - v1 training-acceleration modules + baselines; prompts: TRAINING_ACCELERATION_PROMPT.md (issue #57).
5. CHATGPT_COWORK_BRIEF.md + scheduled tasks: 01:03 app message, 07:00 cooldown follow-up.
6. GUI donation: gui/README.md + FAIR_PLAY_AND_DATA_GOVERNANCE.md.
State at round 170: main=develop=99a2d87; 93 node tests pass; CI queue catching up (latest completed success); no new ChatGPT PRs yet (until 01:03).

## Current status (2026-12-20 ~09:05 NZDT)
- main=develop=de7ea0f; 148/148 node tests pass; make test exit 0 (last run); core + humanlike gates OK.
- CI BLOCKED: GitHub Actions billing ('recent account payments have failed or your spending limit needs to be increased') since the PR #75 merge; jobs fail at runner allocation (runner_id 0). Owner action: Settings > Billing & plans. Push trigger now main-only.
- Today: PR #74 M6 isotonic calibration study (mixed: better logLoss, ECE worse than uniform -> no promotion); PR #75 Elo tournament controller + 100-game registered pilot (0.025->0.032 cap: -10.43 Elo, CI -31.35..+10.43 -> keep old); PR #76 fresh M6 2014 account-disjoint transfer plan (design only); 10 advanced training-acceleration techniques now have v1 helpers (all off by default).
- New owner requirements: platform parity with Stockfish + downloadable exe (PLATFORM_SUPPORT.md); frozen Obsidian 16.0 comparison baseline + measurable strength gains through controlled testing (BENCHMARKS/OBSIDIAN_BASELINE.md, IMPROVEMENT_PROGRAM.md).
- Rating investigation (ChatGPT, owner-driven): CCRL Obsidian 16.0 = 3604 1CPU proxy; 100-position comparison ongoing.
- Next scheduled ChatGPT co-work: 13:35 NZDT.
