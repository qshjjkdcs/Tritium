# ChatGPT co-work brief (01:03 NZDT, 2026-12-20)

Prepared for the scheduled app message. After the collaboration, ChatGPT can
be used again only 6 hours later — schedule the next co-work 6h after this one.

## State snapshot (main at the time of writing)

- Main/develop CI green; latest commits: T=1.1 calibration default (159a958),
  positionKey normalization (1d2acf0) + prefix-compare perf (39da9f2),
  weakness_scan real-game tool (8e7cfc2, 2600a42), exact seeLoss binary
  search (8f9e8a8), min-loss threshold (6f55215), selftests/CI (6f336be,
  c4298ef).
- 64 Node tests pass; make test exit 0; gates all green (core, differential
  24/24, timing, ponder, modular, humanlike, shadow, fuzz, weakness_scan CI).
- Audit #49: M2/M9 re-audit pending. PRs #53/#54 (M16 signal/gate) merged.
  #56 fixed & closed; M11 audit defects fixed.
- Real-data evidence: 1000-game human holdout (868 usable) adaptive top-1
  13.66% vs uniform 4.16%, logLoss 3.036 vs 3.297, ECE 0.0277 vs 0.0206.
- Weakness scan: 2.03% of observed human moves flagged (SEE-losing captures);
  100cp min-loss -> 0.73%; SEE loss histogram 20cp:64 .. 1110cp:2.
- Stockfish sf_19 baseline: 54 games 0W 31L 23D -> ~ -227 Elo (SPRT continue).
- Tritium 200 comparison baseline engine added (baseline200/).

## Asks for ChatGPT (milestones, especially opponent modelling M5–M8 / M16)

1. Re-audit the M2/M9 fixes and the M5/M6 changes above (issue #49).
2. Review the positionKey normalization + T=1.1 calibration default and the
   measurement approach; any leakage / overfitting concerns?
3. Next calibration step: the ECE gap persists; bins show underconfidence in
   the mid range and overconfidence in the lowest bin (global temperature can't
   fix both). Suggest a per-range calibration (isotonic/logistic) with an
   honest train/validation split.
4. M16: what is the next concrete step after #53/#54 (signal + gate)? Real
   engine matches need evidence; propose an experiment.
5. Any remaining audit defects?

## LLM training techniques (priority, per owner)

- TRAINING_METHODS_REGISTER.md: 45 techniques, all NOT STARTED (DRAFT).
- No training pipeline yet (M17). Need: a first-stage dependency graph; pick
  the smallest practical first technique (candidates: synthetic training-data
  generation #3, rejection sampling #17) and a minimal data/manifest design.
- Ask ChatGPT to co-design the first implementation + acceptance criteria;
  DeepSeek implements; keep it offline/evidence-gated.

## Additions since this brief was written
- Training-acceleration v1 modules (from TRAINING_ACCELERATION_PROMPT.md / issue #57): training_dataset (canonical keys, dedupe, game-level split, --cache), search_allocation, replay_priorities, teacher_scores, curriculum_weights, bounded_queue, targeted_selfplay, warm_start, feature_flags, active_learning, successive_halving, population_based, adaptive_loss_weights, auxiliary_targets; tests + CI; TRAINING_ACCELERATION_PLAN.md.
- GUI training-data donation opt-in (owner request): checkbox in setup (default off) + /api/donate/status|consent|game; finished games auto-queued once when consent on (in-memory queue; no cloud upload yet); tests/gui_donation.test.mjs. See FAIR_PLAY_AND_DATA_GOVERNANCE.md.
- Ask ChatGPT: review these, especially the donation consent/governance design and the next training-acceleration step.

## Collaboration started 2026-12-20 ~01:05 NZDT
- App message sent to ChatGPT with the co-worker brief (issues #49/#51/#57, M5/M6 changes, training-acceleration v1, GUI donation).
- ChatGPT replied it re-ran build + 93 Node tests at 992c6e4 (passed) and found two new regression tests exposing broken board symbols and donation writes that reported success after failure — it is fixing them.
- Next ChatGPT co-work: 07:00 NZDT scheduled task (6h cooldown).

## Owner-directed task ~07:20 NZDT 2026-12-20
- Owner asked DeepSeek to give ChatGPT a new task (cooldown waived for this message).
- Sent new task via app: M6 probability calibration study per BENCHMARKS/M6_CHRONOLOGY.md (monotone confidence calibration fitted on covered dev forecasts, shrinkage on separate calibration games, evaluated on untouched final period with paired game-level intervals; plus an Elo old-vs-new protocol as secondary).
- ChatGPT replied: checks untouched games, freezes study design before scoring, keeps calibration offline, verifies pending PRs and documents Elo protocol separately.
- Open PRs now: #67, #72, #73. Next co-work schedule moved to 13:20 NZDT (6h after this session).

## Owner-directed task ~07:33 NZDT: Elo measurement
- Owner asked for a new meaningful ChatGPT task. Sent: implement the controlled paired-Elo protocol in BENCHMARKS/PAIRED_ELO.md (clock controller, paired openings/colour reversal, replay/legality, pair-bootstrap CI); choose one reversible decision-changing candidate, register old/new before play, run the 50-opening pilot; no strength claim from a pilot. Secondary: fresh M6 design on new dates.
- ChatGPT replied: will inspect clock/search code, choose a reversible candidate, register binaries/openings/analysis before starting the pilot; pilot separate from any strength claim.
- PR #74 merged (a3467ad): calibration mixed - logLoss better, ECE worse than uniform -> no promotion. 130 node tests pass.

## Agenda for the 13:35 NZDT co-work (prepared 09:14)
- Ask for the rating-investigation result (CCRL Obsidian 16.0 = 3604 proxy; 100-position comparison) and whether it reached a Tritium rating estimate.
- Next measurable strength candidate: propose a pre-registered pilot (e.g. Contempt 0->20 via paired_clock with per-arm settings + fresh openings). Time-allocation 0.025->0.032 was negative (keep old).
- CI is billing-blocked since #75 merge (owner action); note push trigger is main-only now.
- Ask whether fresh M6 2014 study (PR #76 design) should start.

### 13:35 top ask: NNUE trainer for the self-training pipeline
- We built: version registry (promote/rollback), self-play generator (UCI self-play + PGN provenance), selftrain cycle (self-play -> dataset), prepare (WDL labels, curriculum sampleWeight, replayProbability, warm-start LR recipe, adaptive loss weights, active learning selection, auxiliary targets, multi-fidelity plan), promotion gate (paired bootstrap accept), evaluate subcommand.
- MISSING: the trainer. Obsidian NNUE: FeatureWeights[13][2][6][64][1536] int16, FeatureBiases[1536]; L1Weights[8][1536][16] int8, L1Biases[8][16] float; L2Weights[8][32][32] float, L2Biases[8][32]; L3Weights[8][32] float, L3Biases[8] (net87perm.bin ~30.9 MB). Forward: int16 accumulator -> [0,255] clamps -> mulhi -> uint8 ftOut -> int8 dpbusd -> clipped ReLU + square (L1->L2=16) -> ReLU (L2->L3=32) -> dot -> *400.
- Ask ChatGPT: design + implement an NNUE trainer for this architecture (features/king buckets, quantisation, loss, data pipeline from training.jsonl), or a compatible existing trainer config; plan GPU use (RTX 5060 8GB).

### Trainer status at 11:00 (for the 12:05 co-work)
- tools/nnue_train.py: numpy NNUE trainer; forward matches engine (startpos eval 76.25 -> prints 76). L2 orientation l1o @ L2W[bucket].
- 60-game self-play set (20 ms): 7,583 records, 50/60 draws -> WDL targets 6300x0.5, 645x1, 638x0.
- lr .002 x10 epochs: val .9056 -> .7032 best; candidate 50 ms match 0W-8L (worse). lr .0002 x3: val .7435, 50 ms champion 7W-1D. decisive-boost 3: val .7044; at 10 ms candidate scored .75 (degenerate gate CI -> rejected); at 50 ms score .031 -> rejected.
- Quantised val loss ~= float (.7030 vs .7032) -> quantisation not the culprit.
- OPEN QUESTION for ChatGPT: why does val loss fall but strength drop? Needs: much more data (games scale), better loss/target (search-score distillation?), batching/Adam, LR/regularisation, or backbone freeze.

### Trainer status after PR #77 (for 18:05 co-work)
- PR #77 merged (c22b88f): perspective side-to-move order, gradient fixes, split contract, anchored L3 head; 5 python tests.
- My follow-ups on top: --target-field searchCp (UCI cp -> raw = cp*2.4; MSE) + search_targets.mjs (depth 5/8 search cp).
- Depth-5 full 26.5k targets, 1 epoch lr .002: val MSE .3364->.1730, BCE .5865 vs champion .5927, corr .978; 16g seed7 50ms 50%, 32g seed9 gate Elo -32.7 [-100,+33] (not accepted), 64g seed12 gate Elo -49.2 [-83,-16] -> rejected.
- 3 epochs: -65.9; depth-8 sample (1/5): -112. All rejected. Best candidate ~-45 Elo (near parity was optimistic).
- Next ideas for ChatGPT: better recipe (lower LR / fewer steps / mixing search+MSE with WDL / more varied data / more games), anchored-head on fresh games, deeper search targets on full set.
- Artifacts in %TEMP%\\selftrain_bench4 (cand_searchfull.bin etc.), exe copies %TEMP%\\TritiumCand11.exe (best) / TritiumChampion.exe.
