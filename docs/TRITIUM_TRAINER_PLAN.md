# Tritium-Trainer.exe — local training companion (design, owner request 2026-12-21)

Owner has an RTX 5060 + Ryzen AI 9 HX 370 and wants a downloadable exe that lets
Tritium use large portions of that machine for training. The "Tritium local
training system" panel is the visual target:

- CPU card (Ryzen AI 9 HX 370): Self-play · Data generation · Elo testing · Teacher analysis
- GPU card (RTX 5060): NNUE training · Knowledge distillation · Neural network updates · Policy learning
- arrow -> Validation and checkpointing: test improvements before deploying new networks.

## App design (Windows x64, no admin)

- `Tritium-Trainer.exe` (temporary name; could be `TritiumTrainer-0.1.47.exe`).
- Same design language as Tritium (dark, Inter, title bar); two cards with live
  numbers: jobs/samples/positions, loss, nodes/s, ETA, last checkpoint.
- Resource controls: CPU threads (default: leave 2 logical cores free), GPU VRAM
  budget of the 5060's 8 GB, "only while idle" toggle, Start / Pause / Stop.
  No admin, no overclock, never touches other apps.
- Worker: same exe `--worker` mode launched by the UI; writes `training-data/`
  and checkpoints locally. Results stay local until the owner decides how to
  share (ask: auto-upload vs local folder).
- Safety: stop on gaming/busy (optional), time limit, clean shutdown, resume
  from checkpoint.

## Engineering gaps

1. Current `tools/nnue_train.py` is numpy/CPU only. GPU path needs a PyTorch/CUDA
   trainer (detect `nvidia-smi`; fall back to CPU if torch unavailable).
2. CPU worker can use existing self-play/data tools (tools/selftrain*.mjs).
3. Trained nets must pass fixed-depth/pawn sanity checks + a paired match vs the
   current net before promotion (existing validation workflow).

## Status

Design only; not built yet. First milestone: Trainer shell (GUI + sliders +
worker launch/status + CPU data worker), then GPU trainer.

## Owner specification (2026-12-21 ~14:00 NZDT)

- Trains Tritium, Deuterium and Xenon at once.
- Lets the owner use up to 95% of BOTH CPU and GPU.
- Owner can control training time; must have a fail-safe.
- Separate app from the distributed-testing worker.
- Same interface/home-screen language as all the other exes.
- Xenon's synthwave design but GREEN colour theme; icon is a cube.
## Name (owner, 2026-12-21 ~14:05 NZDT)

The trainer app is **Tritium Fusion** (product name) — executable **Fusion.exe** (TritiumFusion.exe optional). Green synthwave theme, cube icon, trains Tritium + Deuterium + Xenon at once.
