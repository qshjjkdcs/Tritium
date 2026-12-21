# Fusion efficiency baseline — 2026-12-21 (v0.1.48, before optimisations)

## Hardware (owner laptop, measured on this machine)
- NVIDIA GeForce RTX 5060 Laptop GPU — 8151 MiB VRAM
- AMD Ryzen AI 9 HX 370 (Radeon 890M integrated)
- 31.1 GB RAM
- Build: Tritium v0.1.48 (engine version string 0.1.48)

## Method (reproducible)
```
$env:TEMP = ...
node tools/fusion_worker.mjs --minutes 1 --cpu 95 --engine .\Tritium.exe \
  --dir %TEMP%\fusion-baseline --status %TEMP%\fusion-baseline-status.json
```
Worker = Tritium self-play via tools/selftrain.mjs runCycle (one game per cycle,
movetime 50 ms, maxPlies 200).

## Measured baseline (1-minute run, 2026-12-21 ~15:00 NZDT)
- 12 self-play/data cycles in 60 s → 0.20 cycles/s
- 1,414 dataset positions across 12 dataset.jsonl files → **23.6 positions/s**
- dataset.jsonl total = 384,183 bytes ≈ 32 KB per cycle
- fusion-progress.json games = 12; worker state completed (time limit reached)
- First dataset.stats: records 117, train 117, uniqueKeys 114, duplicates 0
- Data: 12 PGNs (10,733 bytes total), 25 json (stats/meta), 12 jsonl

## Metrics not yet measured (to fill)
VRAM efficiency, CPU/GPU idle time, energy/cycle, model improvement per GPU-hour,
verified Elo per compute, convergence speed, network/storage overhead,
cost per validated improvement.

Caveats: one 60-second sample on a laptop; single threaded worker; no warmup
control; this is a starting point only — no optimisation has been applied and
no efficiency claim is made.
