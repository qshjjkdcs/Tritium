# Search Campaign SC-20261230-03 — Xenon Maximum fixed-sample superiority

Status: **pre-registered before any game on the fresh opening book** (2026-12-30).

## Identity

- Campaign ID: `SC-20261230-03`
- Parent record: `docs/XENON_CORE_INTEGRATION_2026-12-30.md`
- Tooling/book commit: `57ebc53` on `feature/xenon-integration-2026-12-30`.
- Engine source commit: `7b8dc2c` (no engine-source changes after this commit; `57ebc53` changes tools, tests, the opening book and docs only).
- Baseline and candidate: the same frozen engine binary, SHA-256
  `94ae2ab140091d53952e3e29001b4c2cb8e362adc6111036f332aa219994a2ca`.
  - Baseline: `Xenon Mode=Normal` (default).
  - Candidate: `Xenon Mode=Maximum` (2x optimum-time threshold on critical signals).
- Fresh opening book: `BENCHMARKS/xenon_validation_2026-12-30/openings.json`,
  1,000 unique roots. File SHA-256
  `34205bbfb7d0b128933472a135b466fc285fb41b17d37915ff0882959dd6539b`;
  `search_sprt` loaded-list pin
  `ef740cf3514656f10e0f285cc7be7ea22800be07bef23d847df510d803191f4f`.
  Derivation README and metadata are in the same folder.
- Balance judge during book derivation: public release `Tritium-0.1.89.exe`
  SHA-256 `b2dd6219cd2f624e7db7ff63c6e37798d6870b846f17340ca704bf79080e64ea`
  (depth 8, `|cp| <= 45`). It is not a match arm.
- Shard analysis: `tools/xenon_campaign_analysis.mjs` at `57ebc53`.

## Hypothesis and pre-registered claim

Xenon Maximum multiplies the optimum-time threshold by 2.0 on critical
positions: close positions (|score| <= 60 UCI cp) with stability <= 1, or a
within-search evaluation swing of at least 70 UCI cp. A trace audit of 20
self-play games with Maximum found decision-changing boosts in 12.5% of
searches (19.0% of its boost decisions), versus 8.4% of searches for Boost in a
separate self-play sample. The audit measures mechanism activity, not playing
strength.

**Hypothesis:** Maximum improves playing strength against Normal at 500 ms + 5 ms
by converting some critical-position boosts into at least one extra completed
iteration.

- Expected direction: positive.
- Expected magnitude: unknown; the audit supplies no Elo estimate. Minimum
  externally meaningful effect: above 0 Elo (superiority).
- Alternative explanations / failure modes: extra time depletes the clock and
  cancels the gain of the extra depth; most boosts are redundant (about 65% of
  Maximum 2x boosts in the audit); opening-level dependence; no effect.
- The fresh book has not been used in any match. Candidate choice was informed
  by the audit and by exploratory Boost screens on the retired pilot book.
  Maximum has not had a prior strength screen.

## Pre-registered design

- **Primary metric:** paired-bootstrap 95% Elo interval lower bound > 0 over
  all 8,000 colour-reversed pairs. The interval is the standard
  `paired_score.bootstrap` (10,000 whole-pair resamples, deterministic LCG seed
  1927) computed through the repository's `summarizeSearchSprt`.
- **Required robustness gate:** opening-cluster bootstrap 95% lower bound > 0,
  resampling the 1,000 opening roots with replacement (preserving all pairs of
  a root) for 10,000 replicates with `paired_clock.rng(1927)`.
- **Fixed sample:** 8 independent shards x 1,000 pairs = 8,000 pairs
  (16,000 games). Seeds `701, 709, 719, 727, 733, 739, 743, 751`. Each shard
  uses `--min-pairs 1000 --max-pairs 1000`, so there is no early stopping for a
  favourable look. Each shard covers every book root once; each root therefore
  appears in 8 pairs across the campaign.
- **Per-shard command shape:** `node tools/search_sprt.mjs` with the frozen
  binary as both `--baseline` and `--candidate`, `--option-b "Xenon Mode=Maximum"`,
  `--openings BENCHMARKS/xenon_validation_2026-12-30/openings.json`,
  `--clock-base 500 --clock-inc 5 --max-plies 120`, the shard's `--seed`,
  `--min-pairs 1000 --max-pairs 1000`, and `--out` to a shard-specific file.
  Runner options: Threads 1, Hash 64, MultiPV 1, HumanLike false, Contempt 0,
  ModularEval false, Move Overhead 10. SPRT `elo0=0`, `elo1=5`,
  `alpha=beta=0.05`, `pseudocount=0.1` are recorded but diagnostic only.
- **Analysis:** `node tools/xenon_campaign_analysis.mjs` with all 8 shard files,
  `--openings BENCHMARKS/xenon_validation_2026-12-30/openings.json`,
  `--expected-pairs 8000 --expected-shards 8 --expected-openings 1000`,
  `--min-lower-95 0 --cluster-min-lower-95 0`, `--require-zero-time-loss`,
  `--require-fixed-sample`, `--require-equal-clusters`, `--require-same-binary`,
  `--gate`, and `--out <summary.json>`. The tool validates shard pins, seeds,
  opening schedule, pair counts and time losses, then computes both intervals.
- **Correctness gates checked before launch:** `mingw32-make test build=avx2`
  pass; UCI conformance 23/23; core gate 110 positions / 3,060 branches /
  91,005 leaves; Xenon core self-test pass; Normal bench 3,629,540 nodes
  (unchanged); new book, analysis and audit tests pass. The frozen binary hash
  above is the tested binary and is used unchanged by all shards.
- **Performance readout:** shard/total elapsed time and time-loss count. Zero
  time-loss games are required for a positive claim.
- **Concurrency:** the eight shards run concurrently on the same machine, each
  with one active single-threaded search at a time. No local builds or other
  CPU-heavy work are run for the duration.
- **Sample-size rationale:** prior 128-pair pilot screens had paired-bootstrap
  standard errors of roughly 7-9 Elo. A normal approximation at 8,000 pairs
  gives an SE of about 1.1 Elo (95% half-width about 2.2 Elo). This gives good
  power for true effects of about 4 Elo or more, while smaller effects may
  remain unresolved. The opening-cluster gate is deliberately more conservative
  than the pooled interval.

## Budget and stopping

- Maximum: 8,000 pairs in this campaign. Stop immediately only for a
  correctness/stability failure or an infrastructure failure.
- An interrupted shard may be resumed from its same checkpoint with the same
  seed and pin, or restarted identically. No substitute seeds, no extra pairs,
  no early stopping based on interim results.
- Any extension beyond 8,000 pairs requires a new pre-registration and fresh
  seeds; no unplanned extension or re-seeding after outcomes.
- Only Maximum versus Normal is confirmatory in this campaign. Boost is not
  part of the decision and any future Boost test needs its own pre-registration.

## Possible outcomes

- **Pass:** both pre-registered lower 95% bounds are > 0, all pair/shard/pin
  checks pass and there are zero time-loss games. This is a statistically
  significant positive result for this exact configuration (two-sided 95%
  intervals, i.e. nominal one-sided 2.5% per bound); it supports review toward
  adoption, not automatic default promotion.
- **Fail:** no positive claim. If the interval spans zero, report unresolved; if
  the upper bound is below zero, record evidence of harm. Normal remains the
  default.

## Outcome

Completed. The execution environment interrupted the eight shards several
times; every shard was resumed from its own checkpoint with the same pin and
seed, and all eight reached exactly 1,000 pairs. No pairs were added, removed
or altered after results, and no interim outcome was used to change the design
or stopping rule.

- **Correctness/performance:** pre-launch gates passed before the run (native
  tests, UCI conformance 23/23, core gate 110/3,060/91,005, Xenon core
  self-test, Normal bench 3,629,540 nodes). The final analysis confirmed
  consistent pins, unique seeds, the scheduled openings, fixed sample sizes
  and the same binary. Zero time-loss games. The sum of `elapsedMs` over all
  16,000 games was 13,974.7 s (per-shard sums 1,741.9-1,753.0 s).
- **Pairs/counts/score/Elo/interval/LLR:** 8,000 pairs; counts
  `[98, 1416, 5281, 1140, 65]`; score 0.4893125; descriptive Elo -7.43.
  Pooled paired-bootstrap 95% interval **-9.86 to -4.97 Elo**; opening-cluster
  bootstrap 95% interval **-9.95 to -4.84 Elo** (1,000 clusters x 8 pairs,
  10,000 resamples, RNG seed 1927). SPRT `0 -> 5` diagnostic LLR -32.95 ->
  accept-h0.
- **Gates:** pairCountOk, openingCountOk, pinsConsistent, seedsUnique,
  sameBinaryOk, fixedSampleOk, equalClustersOk and timeLossOk all true.
  pooledLower95Ok and clusterLower95Ok are false because both lower bounds are
  negative.
- **Were the pre-registered conditions met?** The registered execution and
  correctness conditions were met, but the pre-registered positive decision
  condition (both lower 95% bounds > 0) was not. Both intervals exclude zero on
  the negative side, so this is evidence of a strength regression, not merely
  an unresolved result.
- **Outcome status: rejected.** Maximum is worse than Normal by about 7 Elo in
  this configuration. Do not promote it. Normal remains the default.
- **Limitations:** 500 ms + 5 ms, Threads 1, Hash 64, one fresh 1,000-opening
  book drawn from 106 families, eight pairs per opening, and concurrent
  single-thread shards. The book was balanced with an older independent release
  judge. Nodes and per-arm search time were not recorded by this runner, so the
  performance readout is only total game elapsed time and time losses. The
  result does not establish behaviour at other time controls or for future
  redesigned controllers.
- **Post-hoc clock-use diagnostic (not pre-registered):** reconstructing charged
  time from `remainingMs` shows Maximum used 6,755,674 ms vs Normal 6,570,799 ms
  (+11.55 ms per game; +23.11 ms per pair). More relative time was associated
  with worse pair results (lowest time-difference quartile score 1.1455,
  highest 0.8175) and Maximum used less time than Normal in games it won but
  more in games it lost. This is descriptive, cannot establish causality on
  its own, and is not part of the pre-registered decision. Report:
  `BENCHMARKS/xenon_campaign_20261230_maximum/time_usage_posthoc.json`.
- **Next action:** reject this adaptive threshold policy for promotion and
  investigate why extra time on these critical positions hurts. Raw shard
  records and the analysis report are archived in
  `BENCHMARKS/xenon_campaign_20261230_maximum/`. The fresh 2026-12-30 opening
  book has now been used in a confirmation and must not be reused as an unseen
  validation set.
