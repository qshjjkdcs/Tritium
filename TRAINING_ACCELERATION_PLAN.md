# Training Acceleration — status & plan

Owner-provided prompt: `TRAINING_ACCELERATION_PROMPT.md` (GitHub issue #57).
Rule: profile + baseline first; never claim a speedup or Elo gain without
measurements; advanced items behind flags; no paid cloud without approval.

## Baselines we already have (2026-12-19/20)

- Bench node count: 3,125,283 (deterministic, `bench`).
- Human-game holdout: 1000-game sample, 868 usable, coverage 15.47%,
  adaptive top-1 13.66% vs uniform 4.16%, logLoss 3.036 vs 3.297,
  ECE 0.0277 vs uniform 0.0206.
- Matches: Stockfish sf_19 54 games 0W 31L 23D (~-227 Elo, SPRT continue);
  Tritium 200 baseline: Tritium 2-0.
- Data pipeline: `tools/pgn_to_holdout.mjs`, `tools/holdout.exe`,
  `tools/weakness_scan.exe` (2.03% of observed moves flagged).

## Technique status

| # | Technique | Status |
|---|---|---|
| 1 | Adaptive search allocation | **v1 planner implemented** — `tools/search_allocation.mjs` (cheap-signal score, deep budget, random control sample) |
| 2 | Prioritized experience replay | **v1 sampler implemented** — `tools/replay_priorities.mjs` |
| 3 | Multi-teacher distillation | **v1 helpers implemented** — `tools/teacher_scores.mjs` (white-perspective normalisation, mate handling, WDL, agreement) |
| 4 | Curriculum learning | **v1 weights implemented** — `tools/curriculum_weights.mjs` (phase from FEN, focus boost, uniform floor) |
| 5 | Warm-start / incremental training | **v1 helpers implemented** — `tools/warm_start.mjs` (architecture signature compatibility, warmup+cosine LR) |
| 6 | Intelligent dataset filtering | **v2 implemented** — `tools/training_dataset.mjs` |
| 7 | Targeted self-play | **v1 target selection implemented** — `tools/targeted_selfplay.mjs` (weakness clusters by canonical position) |
| 8 | Asynchronous pipeline | **v1 primitive implemented** — `tools/bounded_queue.mjs` (BoundedQueue backpressure, runPool) |
| 9 | Mixed precision / hardware | DEFERRED — no training framework/GPU yet; benchmark when a trainer exists |

## Dataset filtering v2 (#57)

At 992c6e4 reversing two PGNs (e4 e5 Nf3 and e4 c5 Nf3, seed 4,
test fraction 0.5, validation fraction 0) swapped split membership.
The first game also owned the shared e4 example regardless of split.

Version game-sequence-v2 assigns identical legal move sequences together,
independent of index and headers. The game index still locates the source.
Deduplication prioritizes train, validation, then test. It keeps the
halfmove clock and current occurrence count. The four-field key remains
available for grouping. Full repetition adjudication needs the game history.

Monitor crossSplitDuplicates and sharedPositionKeys. Different replies from
the same board can still appear across splits. This split measures general
game holdout only. Reserve independent opponent and opening families for
generalization tests. The new schema invalidates earlier cache keys.
Use a trusted private cache directory and exclude evaluation records from
replay. Rebuild caches when parser or schema changes.

Windows Node 24, uncached synthetic fixture of 200 games with different
Event headers and identical moves (e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6), all train.
Three interleaved runs of buildDataset took 132/98/99 ms on v1 versus
58/53/54 ms on v2, eight retained records each. V2 uses chess.js pre-move
FENs directly and avoids a second SAN replay. This duplicate-heavy fixture
does not establish real-corpus throughput or strength. V2 buffers rows
before deduplication, so measure peak memory on larger inputs.

Historical measurements below predate v2. Next verify equal-data and
equal-compute runs on a fixed independent corpus before tuning samplers.

## Data-pipeline timing baseline (1000-game PGN, this machine)
- tools/training_dataset.mjs: ~5.2 s
- tools/pgn_to_holdout.mjs: ~2.6 s
- holdout.exe: ~0.68 s
- (measured 2026-12-19 ~22:20 NZDT; use these as the before-baseline when optimising the data path)

## Cache measurement (training_dataset --cache)
- cold 11.0 s -> warm 0.27 s / 0.15 s (7.7 MB JSON cache). ~40-70x warm speedup. --cache <dir> is optional; .cache/ git-ignored.

## Advanced techniques (behind flags, all off by default)
- tools/feature_flags.mjs registers the 10 advanced techniques (auxiliaryObjectives, activeLearning, metaLearning, populationBasedTraining, continualLearning, adversarialSelfPlay, targetedSearchControl, adaptiveLossWeighting, multiFidelity, quantizationAwareTraining). All false; enable via env TRITIUM_FLAG_<UPPER_SNAKE>=1. None implemented yet; tests in tests/feature_flags.test.mjs.

- activeLearning: **v1 acquisition scoring** 	ools/active_learning.mjs (weighted uncertainty/disagreement/novelty/expectedValue, top-k with random exploration slice); flag still off by default.

- multiFidelity: **v1 successive-halving schedule** 	ools/successive_halving.mjs (candidate counts + budget growth, selectSurvivors); flag off.
## Advanced technique status (all flags off by default)

| Advanced technique | Flag | Status |
|---|---|---|
| Auxiliary learning objectives | auxiliaryObjectives | v1 target helpers (`tools/auxiliary_targets.mjs`) |
| Active learning | activeLearning | v1 acquisition scoring (	ools/active_learning.mjs) |
| Meta-learning / adaptive opponent curriculum | metaLearning | NOT STARTED |
| Population-based training | populationBasedTraining | v1 helper (`tools/population_based.mjs`) |
| Continual learning | continualLearning | NOT STARTED |
| Adversarial self-play | adversarialSelfPlay | NOT STARTED |
| Targeted search control | targetedSearchControl | NOT STARTED |
| Adaptive loss weighting | adaptiveLossWeighting | v1 helper (`tools/adaptive_loss_weights.mjs`) |
| Multi-fidelity optimisation | multiFidelity | v1 successive halving (	ools/successive_halving.mjs) |
| Quantisation-aware training | quantizationAwareTraining | NOT STARTED |

### Unseen-position evaluation (#57)

Use --disjoint-positions for a separate benchmark on unseen boards.
The earliest split owns all replies from a position, including transpositions
and other clock values. Full FEN and occurrence remain in retained records.
sharedPositionKeys measures overlap before filtering. excludedRows counts
removed rows. Report remaining counts and reject empty holdouts before
fitting or scoring. This changes the evaluation population. Retain the
game-level mode for returning-position prediction. Neither establishes
opponent or opening-family independence.
