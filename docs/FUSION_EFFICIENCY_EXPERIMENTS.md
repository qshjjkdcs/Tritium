# Fusion efficiency experiments (2026-12-21)

## E1 - two parallel worker lanes (measured)
- Method: launch two 
ode tools/fusion_worker.mjs --minutes 1 --cpu 95 --engine .\Tritium.exe processes concurrently, separate dirs/status files; same laptop & build as the baseline.
- Result: lane1 11 games + lane2 9 games = 20 cycles in 60 s (vs 12 single-lane).
- Dataset positions: 3,014 -> 50.2 positions/s vs 23.6/s baseline = **2.13x throughput**.
- Conclusion: single-lane self-play is not saturating the Ryzen AI 9 HX 370; worker parallelism is a validated first efficiency gain. Needs CPU budget accounting (2 lanes at "95%" is not 95% total - the UI cap needs to divide threads across lanes) before default adoption; GPU not involved in this test.

## Baseline reference
- v0.1.48: 12 cycles/60s; 1,414 positions; 23.6 pos/s (docs/FUSION_EFFICIENCY_BASELINE_2026-12-21.md).