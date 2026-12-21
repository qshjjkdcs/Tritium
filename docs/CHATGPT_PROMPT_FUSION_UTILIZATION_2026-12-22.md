# Prompt for ChatGPT/Codex — Fusion CPU & GPU sustained utilization instability

Work in the Tritium repository at `C:\Users\ihfie\Documents\Tritium` (public GitHub:
https://github.com/qshjjkdcs/Tritium — branch `develop`, `main` is source-only). Read these files first:
- docs/GOAL_ARCHIVE_FUSION_TRAINING_2026-12-21.md
- docs/FUSION_SYNC_AND_UTILIZATION_PLAN_2026-12-21.md
- docs/FUSION_GPU_UTILIZATION_EXPERIMENTS_2026-12-21.md

Relevant code/state files:
- tools/fusion_worker.mjs (lanes, overlap self-play lanes during GPU cycle, 200 ms nvidia-smi probe,
  hpChoose/hpRecord hparam search, default epochs 300, default val-games 32)
- tools/fusion_jobcap.cpp (Windows Job Object CPU cap helper)
- tools/fusion_torch_train.py, tools/fusion_validate.mjs, tools/fusion_cycle.mjs
- src/deuterium_gui.cpp (Fusion UI Start: the Job Object, worker command, utilization lines)
- fusion-status.json and fusion-runs/gpu-cycle/cycle-report.json (live state)

PROBLEM: at CPU 95% and GPU 95% Fusion's sustained utilization is unstable.
- CPU measured: UI 60s external sample avg 89.8% / 85.5% samples >=90 / max 100; a 2.5-min CLI run
  avg 86.7% (82.7% >=90); but a 3-min CLI run only avg 72.4% (66.7% >=90, worker telemetry 84.2).
  With 32 validation games validation wall time was 76s; full cycles 82–137s. Stage-aware overlap
  (6 lanes during labelling, 24 otherwise) made CPU worse (avg 54.3%) and was reverted.
- GPU: default 12 epochs avg 0.2–0.6% / peak 16–22%; 300 epochs avg 30.35% max 57%; 1000 epochs
  avg 41.17% max 58%. 95% is not reachable with the current tiny full-batch NNUE (measured limit).
- Fixed already: duplicate UI Job Object CPU rate cap removed (UI job only KILL_ON_JOB_CLOSE; worker
  fusion_jobcap is the single 95% cap); overlap self-play lanes during GPU cycle; GPU probe
  900→200 ms; default val-games 8→32; default epochs 12→300; hparam reward persistence bug fix.

YOUR TASK: fix the CPU sustained instability and get the best achievable sustained GPU utilization.
Build a real closed-loop controller (hysteresis/smoothing; handle startup/tail, overlap lanes vs
labelling/validation contention, nested caps), sustain GPU training work as far as useful without
redundant computation (document the honest 95% limit), and verify with 5+ minute external CPU and
nvidia-smi sampling through the actual Fusion UI exe path (not only CLI). Do not claim any fix
without measurements. Update docs with evidence. Respect the release gate in the goal archive:
verify before releasing; update Pages builds list; repo is public — no owner name in public files;
protect concurrent dirty files (BENCHMARKS/uci_conformance.json); no hidden PowerShell download
patterns. Report exact files changed, measurements, and remaining blockers.
