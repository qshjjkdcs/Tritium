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

## Files

- `summary.json`: the pre-registered analysis report. SHA-256
  `118566c8ee9db41e8bc41839167d3f89151b1b4df96fa168123242451cc09b73`.
  It records the file SHA-256 of every shard.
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
