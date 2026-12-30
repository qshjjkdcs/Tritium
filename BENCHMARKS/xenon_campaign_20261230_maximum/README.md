# Xenon Maximum confirmation — SC-20261230-03 (rejected)

Fixed-sample, pre-registered superiority test of `Xenon Mode=Maximum` versus the
default `Xenon Mode=Normal`, both using the same frozen binary.

- Campaign pre-registration: `docs/SC-20261230-03-Xenon-Maximum-superiority.md`.
- Frozen engine SHA-256:
  `94ae2ab140091d53952e3e29001b4c2cb8e362adc6111036f332aa219994a2ca`.
- Fresh opening book: `BENCHMARKS/xenon_validation_2026-12-30/openings.json`,
  file SHA-256
  `34205bbfb7d0b128933472a135b466fc285fb41b17d37915ff0882959dd6539b`,
  1,000 roots, 8 pairs per root.
- Protocol: 8 shards x 1,000 pairs = 8,000 colour-reversed pairs (16,000 games);
  seeds 701, 709, 719, 727, 733, 739, 743, 751; 500 ms + 5 ms; max 120 plies;
  Threads 1; Hash 64; minPairs = maxPairs = 1,000. No early stopping.
- The campaign was interrupted several times by the execution environment and
  resumed from the same per-shard checkpoints with the same pins. All shards
  completed at exactly 1,000 pairs. No pairs were added, dropped or modified in
  response to results; no interim outcome was used to change the design.

## Result

- Pair-score counts `[98, 1416, 5281, 1140, 65]` for buckets 0, 0.5, 1, 1.5, 2
  (Maximum's points per pair).
- Score 0.4893125; descriptive Elo **-7.43**.
- Pooled paired-bootstrap 95% interval **-9.86 to -4.97 Elo**.
- Opening-cluster bootstrap 95% interval **-9.95 to -4.84 Elo** (1,000 clusters
  x 8 pairs, 10,000 resamples, RNG seed 1927).
- SPRT `0 -> 5` diagnostic: LLR -32.95 -> accept-h0.
- Zero time-loss games. Sum of game elapsed times over all 16,000 games
  13,974.7 s (per-shard sums 1,741.9-1,753.0 s).
- Analysis gates: pair count, opening count, pin consistency, unique seeds,
  same-binary, fixed-sample, equal clusters and zero time-loss all true. The
  two positive lower-bound gates are false because both intervals are negative.

**Outcome status: rejected.** Maximum is worse than Normal by about 7 Elo in
this configuration; no positive claim is supported. The pre-registered pass
condition did not hold. Normal remains the default and Maximum must not be
promoted on the current evidence. This says nothing by itself about other time
controls, thread/hash settings, or future redesigned controllers.

## Post-hoc clock-use diagnostic (not pre-registered)

`tools/xenon_campaign_time_audit.mjs` reconstructs charged clock time for each
engine from `remainingMs`, the number of timed moves, the 500 ms base and the
+5 ms increment. Opening moves are untimed and there were no time-loss games.
The report is in `time_usage_posthoc.json`.

- Normal used 6,570,799 ms and Maximum used 6,755,674 ms in total:
  **+184,875 ms**, or **+11.55 ms per game** (+2.8%). Per pair the mean
  (Maximum minus Normal) difference was **+23.11 ms** (descriptive 95% interval
  22.28 to 23.94 ms); Maximum used more time in 5,841 of 8,000 pairs.
- Extra relative time was associated with worse results, not better ones.
  Quartiles of pair time difference (Maximum minus Normal) gave:

  | Quartile | Mean pair time difference | Mean Maximum points per pair |
  |---|---:|---:|
  | 1 | -25.75 ms | 1.1455 |
  | 2 | +11.98 ms | 1.01875 |
  | 3 | +36.25 ms | 0.93275 |
  | 4 | +69.96 ms | 0.8175 |

  Pair points range 0-2, with 1 even. The gradient is monotonic: the more
  relative time Maximum used, the worse its pair score.
- By game result, Maximum used a mean 368.17 ms in games it won (Normal 385.30),
  432.85 ms in draws (Normal 420.92), and 391.92 ms in games it lost (Normal
  359.67). These are per-game means and are descriptive.

This post-hoc association cannot by itself establish causality: difficult
positions can both trigger the boost and lead to losses. It is consistent with
the randomized negative result, however, and argues against simply increasing
the boost multiplier. It was not a pre-registered endpoint and supports no
independent significance claim.

## Files

- `summary.json`: the pre-registered analysis report. SHA-256
  `118566c8ee9db41e8bc41839167d3f89151b1b4df96fa168123242451cc09b73`.
  It records the file SHA-256 of every shard.
- `time_usage_posthoc.json`: the post-hoc clock-use report.
- `maximum-shard-701.json` ... `maximum-shard-751.json`: raw
  `tritium-search-sprt-v1` records, each 1,000 pairs with movement and clock
  data and the original pin/config.
- `analysis.log`: the pre-registered analysis command's captured output (empty
  on success; the report is in `summary.json`).

Reproduce the analysis from the repository root:

```
node tools/xenon_campaign_analysis.mjs \
  --shard BENCHMARKS/xenon_campaign_20261230_maximum/maximum-shard-701.json \
  --shard BENCHMARKS/xenon_campaign_20261230_maximum/maximum-shard-709.json \
  --shard BENCHMARKS/xenon_campaign_20261230_maximum/maximum-shard-719.json \
  --shard BENCHMARKS/xenon_campaign_20261230_maximum/maximum-shard-727.json \
  --shard BENCHMARKS/xenon_campaign_20261230_maximum/maximum-shard-733.json \
  --shard BENCHMARKS/xenon_campaign_20261230_maximum/maximum-shard-739.json \
  --shard BENCHMARKS/xenon_campaign_20261230_maximum/maximum-shard-743.json \
  --shard BENCHMARKS/xenon_campaign_20261230_maximum/maximum-shard-751.json \
  --openings BENCHMARKS/xenon_validation_2026-12-30/openings.json \
  --expected-pairs 8000 --expected-shards 8 --expected-openings 1000 \
  --min-lower-95 0 --cluster-min-lower-95 0 \
  --require-zero-time-loss --require-fixed-sample --require-equal-clusters \
  --require-same-binary --gate
```

Omit `--out` to print the report to stdout; the archived report is in
`summary.json`. The command exits non-zero because the pre-registered positive
gate failed.
