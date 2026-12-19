# Training Acceleration â€” status & plan

Owner-provided prompt: `TRAINING_ACCELERATION_PROMPT.md` (GitHub issue #57).
Rule: profile + baseline first; never claim a speedup or Elo gain without
measurements; advanced items behind flags; no paid cloud without approval.

## Baselines we already have (2026-12-19/20)

- Bench node count: 3,125,283 (deterministic, `bench`).
- Human-game holdout corrected in BENCHMARKS/M6_CHRONOLOGY.md. Historical
  White-only file-order results mixed players and trained on future games.
- Matches: Stockfish sf_19 54 games 0W 31L 23D (~-227 Elo, SPRT continue);
  Tritium 200 baseline: Tritium 2-0.
- Data pipeline: `tools/pgn_to_holdout.mjs`, `tools/holdout.exe`,
  `tools/weakness_scan.exe`.

## Technique status

| # | Technique | Status |
|---|---|---|
| 1 | Adaptive search allocation | **v1 planner implemented** â€” `tools/search_allocation.mjs` (cheap-signal score, deep budget, random control sample) |
| 2 | Prioritized experience replay | **v1 sampler implemented** â€” `tools/replay_priorities.mjs` |
| 3 | Multi-teacher distillation | **v1 helpers implemented** â€” `tools/teacher_scores.mjs` (white-perspective normalisation, mate handling, WDL, agreement) |
| 4 | Curriculum learning | **v1 weights implemented** â€” `tools/curriculum_weights.mjs` (phase from FEN, focus boost, uniform floor) |
| 5 | Warm-start / incremental training | **v1 helpers implemented** â€” `tools/warm_start.mjs` (architecture signature compatibility, warmup+cosine LR) |
| 6 | Intelligent dataset filtering | **v2 implemented** â€” `tools/training_dataset.mjs` |
| 7 | Targeted self-play | **v1 target selection implemented** â€” `tools/targeted_selfplay.mjs` (weakness clusters by canonical position) |
| 8 | Asynchronous pipeline | **v1 primitive implemented** â€” `tools/bounded_queue.mjs` (BoundedQueue backpressure, runPool) |
| 9 | Mixed precision / hardware | DEFERRED â€” no integrated GPU training benchmark yet; benchmark when a trainer exists |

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
- tools/feature_flags.mjs registers the 10 advanced techniques (auxiliaryObjectives, activeLearning, metaLearning, populationBasedTraining, continualLearning, adversarialSelfPlay, targetedSearchControl, adaptiveLossWeighting, multiFidelity, quantizationAwareTraining). All false; enable via env TRITIUM_FLAG_<UPPER_SNAKE>=1. See the implementation table below and tests in tests/feature_flags.test.mjs.

- activeLearning: **v1 acquisition scoring** tools/active_learning.mjs (weighted uncertainty/disagreement/novelty/expectedValue, top-k with random exploration slice); flag still off by default.

- multiFidelity: **v1 successive-halving schedule** tools/successive_halving.mjs (candidate counts + budget growth, selectSurvivors); flag off.
## Advanced technique status (all flags off by default)

| Advanced technique | Flag | Status |
|---|---|---|
| Auxiliary learning objectives | auxiliaryObjectives | v1 target helpers (`tools/auxiliary_targets.mjs`) |
| Active learning | activeLearning | v1 acquisition scoring (tools/active_learning.mjs) |
| Meta-learning / adaptive opponent curriculum | metaLearning | v1 challenge-band curriculum (tools/opponent_curriculum.mjs); UCB1 bandit tools/meta_learning.mjs |
| Population-based training | populationBasedTraining | v1 helper (`tools/population_based.mjs`) |
| Continual learning | continualLearning | v1 replay mix / forgetting / EWC penalty (tools/continual_learning.mjs) |
| Adversarial self-play | adversarialSelfPlay | v1 opponent-weight helper (tools/adversarial_selfplay.mjs) |
| Targeted search control | targetedSearchControl | v1 targeted budget boost (tools/targeted_search_control.mjs) |
| Adaptive loss weighting | adaptiveLossWeighting | v1 helper (`tools/adaptive_loss_weights.mjs`) |
| Multi-fidelity optimisation | multiFidelity | v1 successive halving (tools/successive_halving.mjs) |
| Quantisation-aware training | quantizationAwareTraining | v1 symmetric fake-quantisation helpers (tools/quantization_aware.mjs) |

### Unseen-position evaluation (#57)

Use --disjoint-positions for a separate benchmark on unseen boards.
The earliest split owns all replies from a position, including transpositions
and other clock values. Full FEN and occurrence remain in retained records.
sharedPositionKeys measures overlap before filtering. excludedRows counts
removed rows. Report remaining counts and reject empty holdouts before
fitting or scoring. This changes the evaluation population. Retain the
game-level mode for returning-position prediction. Neither establishes
opponent or opening-family independence.

## Local capacity baseline (#57)

Run node tools/local_capacity.mjs ./Tritium with a trusted local build.
This uses only fixed synthetic inputs, no donation queue or human games.
It starts one UCI engine, requests one thread and 16 MiB hash, warms up,
then runs full, filtered, filtered, full. Each position starts a new game
at depth 7. No move labels are retained. The JSON includes proposal settings,
batch digests, reported nodes and wall-clock timings. Batch time includes
generation, replay, filtering, search and legal-move validation. Per-position
latency includes engine reset and validation. Startup and warmup are excluded.
The workload uses isolated FENs and does not assess history-sensitive labels.

Local Windows x64 AVX2 -O2 nopgo, engine cf582cd, Node 24.15.0.
Engine SHA256 55938ffb62767a10664cbb3638ace8703a5b4f7f5e29130244e9c5fd42e77275.
Embedded net87perm.bin SHA256 26cc34cc2f8df06d2c0c0cc0c2fade6cd354326c5c73e363fa6284d3e3362b16.

| Opening acceptance | Positions | Reported nodes | Batch ms | Preparation ms | Mean / median / p95 ms |
|---|---:|---:|---:|---:|---|
| 1 | 89 | 466292 | 486.08 | 105.51 | 4.27 / 4.04 / 6.86 |
| 0.5 | 39 | 207558 | 230.66 | 71.92 | 4.07 / 4.01 / 7.05 |
| 0.5 | 39 | 207558 | 220.25 | 68.30 | 3.89 / 3.76 / 7.67 |
| 1 | 89 | 466292 | 417.74 | 67.56 | 3.93 / 3.84 / 6.13 |

The shorter batches searched fewer positions. Keep full acceptance as the
control until matched held-out loss, tactical coverage and total training cost
justify sampling. This small CPU fixture cannot predict GPU memory requirements,
sustained match throughput or playing strength.

Keep this work local. Revisit rented compute when a representative job
repeatedly exceeds an agreed completion target or measured memory capacity
after local optimisation. Record peak RAM/VRAM, throughput, queue delay,
quality and total cost on the same workload. Treat a shared coordinator
for remote workers as a separate decision. Local timing does not establish
readiness for public access. Require owner approval before paid provisioning.

## All advanced techniques v1 (2026-12-20)
All 10 advanced techniques now have v1 helpers, still off by default (feature flags): auxiliaryObjectives, activeLearning, metaLearning (opponent curriculum), populationBasedTraining, continualLearning, adversarialSelfPlay, targetedSearchControl, adaptiveLossWeighting, multiFidelity, quantizationAwareTraining. None has been enabled in production or measured in a trainer.
