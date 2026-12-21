# Xenon burst pilot result (2026-12-21)

- Harness: tools/paired_clock.mjs, 50 colour-reversed pairs (100 games), TC 10+0.1, Threads 1, Hash 64, MultiPV 1.
- Arms: same exe (sha f4422047...); old = Normal (no marker), new = attached + xenonmode=Boost.
- Burst tested: the first stability-only condition (searchStability <= 1 -> optimum threshold x1.5).
  This pilot was frozen before the later live-game analysis change; a re-pilot is needed for that.

## Result — NEGATIVE

- new (Boost): W 0, D 96, L 4 -> score 0.48, Elo -13.9, 95% CI [-27.9, -3.5].
- old (Normal) won 4 games. No timeouts, crashes, illegal moves or missing telemetry.
- nodes new 2,716,579,462 vs old 2,758,708,839; wall new 1483.5 s vs old 1467.9 s.
- Decision: do NOT promote the burst. Default stays Normal; Boost/Maximum remain opt-in experimental.
  The burst is not enabled by default. Next: re-pilot the live-analysis decision before any claim.
- Raw results: BENCHMARKS/xenon_burst_results/pair-01..50.json/.pgn