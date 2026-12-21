# Fusion efficiency experiments (2026-12-21)

## E1 - two parallel worker lanes (measured)
- Method: launch two 
ode tools/fusion_worker.mjs --minutes 1 --cpu 95 --engine .\Tritium.exe processes concurrently, separate dirs/status files; same laptop & build as the baseline.
- Result: lane1 11 games + lane2 9 games = 20 cycles in 60 s (vs 12 single-lane).
- Dataset positions: 3,014 -> 50.2 positions/s vs 23.6/s baseline = **2.13x throughput**.
- Conclusion: single-lane self-play is not saturating the Ryzen AI 9 HX 370; worker parallelism is a validated first efficiency gain. Needs CPU budget accounting (2 lanes at "95%" is not 95% total - the UI cap needs to divide threads across lanes) before default adoption; GPU not involved in this test.

## Baseline reference
- v0.1.48: 12 cycles/60s; 1,414 positions; 23.6 pos/s (docs/FUSION_EFFICIENCY_BASELINE_2026-12-21.md).
## E2 - worker --lanes 2 (implemented, measured smoke)

- fusion_worker.mjs now accepts --lanes N: spawns N child workers, each with cpu/N budget, lane dirs/status separate.
- Smoke test 60 s: lane0 12 games, lane1 11 games = 23 cycles (~61-65 s wall) vs 12 baseline = ~1.9x.
- BUG: parent aggregate status file was not written in this run (child statuses exist). Need to fix before adopting by default.

- FIXED: parent status was missing because status() read start before its const init (TDZ). Moved start/end above the lanes block. Re-test: 2 lanes, 60 s -> games=24, lanes=2, elapsedSec=63, budgetCpuPct=95, parent status written. E2 measured: 24 cycles/63 s = 2.0x baseline (12/60 s).

## E3 - worker --lanes 4 (measured)

- Command: node tools/fusion_worker.mjs --minutes 1 --cpu 95 --lanes 4 --engine .\Tritium.exe
- Result: games=45, lanes=4, elapsedSec=62, budgetCpuPct=95 (parent status written).
- vs 2 lanes 24 games/63s -> 1.875x; vs single-lane baseline 12/60s -> ~3.75x.
- Next: adopt lanes=4 in UI if repeatable; check CPU saturation/thermal and whether lanes >4 helps.

## E3b - 4-lane repeat (measured)

- Second identical run: games=45, lanes=4, elapsedSec=65 -> repeatable (E3 was 45/62s).
- Adopted in Fusion UI (--lanes 4, commit bfdbb63); baseline 12/60s -> ~3.75x.

## E4 - worker --lanes 8 (measured)

- Command: --minutes 1 --cpu 95 --lanes 8. Result: games=88, lanes=8, elapsedSec=65, budgetCpuPct=95.
- vs 4 lanes 45/62-65s -> ~1.96x; vs single-lane baseline 12/60s -> ~7.3x.
- Worker caps lanes at 8 in code (Math.min(8,...)). Scaling has not saturated at 8; next: adopt lanes=8 in UI (pending CPU saturation/thermal check) or raise cap.

## E5 - CPU utilisation during 8-lane run (measured)

- Sampled Windows '\\Processor(_Total)\\% Processor Time' every ~0.9 s during a 60 s 8-lane worker run: 45 samples, avg 35.5%, max 60%.
- Result that run: games=98, lanes=8, elapsedSec=69, budgetCpuPct=95.
- Reading: 8 lanes are far below the 95% CPU budget. Cap is not being approached; further scaling/lane count is worth testing before cap enforcement.

## E6 - worker --lanes 16 (measured)

- Lane cap raised 8 -> 16 in fusion_worker.mjs. Run: --minutes 1 --cpu 95 --lanes 16 -> games=171, lanes=16, elapsedSec=69, budgetCpuPct=95.
- vs 8 lanes 98/69s -> 1.74x; vs single-lane baseline 12/60s -> ~14x.
- CPU utilisation during this 16-lane run was not sampled (E5 8-lane was avg 35.5%). Adopted lanes 16 in UI (subject to later CPU-cap check).

## E7 - CPU with 16 lanes: EXCEEDS CAP
- 16-lane run: games=166/69s; CPU avg 67.2%, MAX 100% -> breaches 95% cap transiently. Do not default 16 lanes without OS-level cap.

## E8 - CPU with 12 lanes: within cap
- 12-lane run: games=130/69s; CPU avg 48.6%, max 75.4% (45 samples) -> within 95% budget. Default = 12 lanes.

## E8 final metric (measured)
- 12-lane compliant run datasets: 17,733 positions in 69 s -> **257 positions/s** vs 23.6/s baseline = **10.9x**. CPU avg 48.6%%, max 75.4%%. 130 games. Adopted (UI lanes 12, v0.1.51).

## E9 - batched CUDA NNUE forward (measured)
- 2000 real self-play positions (25 dataset files), torch 2.11.0+cu128 on RTX 5060.
- max abs diff vs numpy 1.19e-7; CUDA batch 21.1 ms vs numpy 126.0 ms -> ~6x forward-only. (124 positions: 4.8 vs 7.5 ms, ~1.56x.)
- Forward only - no backward/training yet; promising baseline for the GPU trainer port.

## E10 - first CUDA Torch trainer (measured)
- tools/fusion_torch_train.py: torch Parameters from net89perm.bin, batched sparse forward + autograd searchCp MSE, full-batch SGD lr 0.001.
- 88 labelled rows (searchCp depth 5 + target): 1 epoch 0.237 s; pre-update sum loss 16.620016 vs numpy 16.620015 (diff ~6e-7) -> forward/loss matches numpy.
- Gradient equivalence / optimizer parity still to validate; loss reduction scaling differs from nnue_train's printed epoch loss (not directly comparable yet).
