# Tritium Fusion — handoff / implementation status (2026-12-21, after round 146)

Authoritative specs: docs/FUSION_FINAL_DECISIONS_2026-12-21.md (owner 16:02 approval), docs/FUSION_ULTRA_EFFICIENT_ARCHITECTURE_2026-12-21.md, docs/TRITIUM_TRAINER_PLAN.md.

## Released
- v0.1.51 (Latest): https://github.com/qshjjkdcs/Tritium/releases/tag/v0.1.51 — Fusion-0.1.51.exe + Tritium/Deuterium/Xenon; SHA-256 all `BA540579383AC7844E93A82108B80F42EBE24953AFB29CC4F50A9116AC39B897`. Main README/SUBENGINE_BUILDS links v0.1.51.
- Green synthwave Fusion home, trainer page (CPU/GPU budget 95, time limit, Start/Pause/Stop, auto-stop), 12-lane self-play worker (E8: 130 games/69s, 17,733 positions → 257 pos/s = 10.9x baseline; CPU avg 48.6% max 75.4%; 16 lanes rejected: max CPU 100%).
- White rounded-square green-cube taskbar icon = fusion.ico resource 10. Home-screen mark = previous transparent green cube resource 11 (fusion_home.ico), split in commit 124febd.
- Unreleased on develop since v0.1.51: animated Fusion home mark (fusionMark, eyes follow cursor; 18975a0), worker GPU cycle hook (--python; 18975a0), UI passes --python from FUSION_PYTHON env (1ffc21e). Need next release.

## Dev tree (develop)
- `tools/fusion_worker.mjs`: args --minutes --cpu --engine --dir --status --lanes N (cap 16; UI uses 12). --lanes spawns child workers, cpu/N each, parent aggregates status. `--python <path>` enables GPU cycle: after a self-play run whose first dataset row has `"split":"train"`, spawnSync `fusion_cycle.mjs`; status fields gpuCycle (done/error/running), gpuLoss. Tested 1-lane 1 min: 11 games, gpuCycle done, 68 labelled rows, loss 13.91.
- `tools/fusion_cycle.mjs`: self-play run dir → fusion_label_search (searchCp+target) → filter split==train → fusion_torch_train.py (--out candidate.bin --save trainer.pt, --resume if exists) → reload check verify_candidate.py → cycle-report.json. Tested 88 rows: label 88/88, loss 16.62, max_abs_eval_change 1.0266. NOT yet: engine validation/promotion, DB/cache, pipelining, scheduling.
- `tools/fusion_label_search.mjs`: UCI depth-N search labels; `--meta selfplay.meta.json` adds side-to-move target (1-0=1, 0-1=0, else .5); --limit.
- `tools/nnue_train.py`: original numpy trainer (CPU). `tools/fusion_torch_train.py`: CUDA torch trainer: params from net, batched sparse feature transformer (1536), bucket heads, searchCp MSE, SGD full batch; --data --net --epochs --lr --out --save --resume --limit. Validated loss parity with numpy (16.620016 vs 16.620015), L3B gradients identical, deeper FD checks mostly (one clamp-kink mismatch), 3 epochs loss 16.62→12.37→10.13; --resume after 2 epochs gives epoch-3 loss 10.126 exactly; --out loads.
- `tools/nnue_gpu_check.py`, `nnue_gpu_batch.py`: single/batched CUDA-forward equivalence (1e-7); E9: 2000 positions CUDA 21.1ms vs numpy 126ms (~6x forward).
- CUDA env: PyTorch 2.11.0+cu128 installed into C:\Users\ihfie\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe (torch.cuda True, RTX 5060 Laptop 8151 MiB). FUSION_PYTHON env var points the exe to this python.
- `tools/fusion_worker.mjs` currently only Tritium self-play + optional GPU cycle. NO Deuterium or Xenon training jobs, NO scheduler, NO OS CPU cap, NO packaging, NO rich telemetry, NO engine validation/promotion.
- Benchmark docs: docs/FUSION_EFFICIENCY_BASELINE_2026-12-21.md; docs/FUSION_EFFICIENCY_EXPERIMENTS.md (E1–E10).

## Next priorities (acceptance criteria)
1. Tritium: engine validation + promotion gate; telemetry (loss/val loss/pos/s/ETA/checkpoint/CPU/GPU/RAM/VRAM/dataset progress/backend/status); resume across restarts; integrate GPU cycle properly in worker/scheduler.
2. Deuterium pipeline: small licensed data generator (Lichess sample), simulated calibration games (clearly labelled), light GBDT mistake model + Glicko/Bayesian skill estimator, versioned model package + validator + loader, profiles separate.
3. Xenon pipeline: controlled search telemetry + alternative-budget policies, labels/counterfactual labels, lightweight policy model, compact versioned format, held-out validation vs baseline (equal budgets, Elo/latency/efficiency, fair play).
4. Scheduler for 3 job types: concurrent when resource permits, dynamic CPU/GPU, independent checkpoints, priority, contention prevention, resume, local/cloud workers.
5. Windows OS-level CPU cap applying to subprocesses (Job Object CPU rate control etc.), 95% hard cap.
6. Node-independent packaging (bundle worker; guided GPU dependency install; clean-env test).
7. Efficiency benchmarks reproducible for every optimization; never fabricate telemetry.

## Useful commands
- Build: add WinLibs mingw64\bin (from %LOCALAPPDATA%\Microsoft\WinGet\Packages\WinLibs.POSIX.UCRT*) to PATH then `mingw32-make -j4 nopgo build=avx2`; copy Tritium.exe→Deuterium/Xenon/Fusion.exe.
- Python: C:\Users\ihfie\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe (has numpy, torch 2.11.0+cu128).
- Worker test: `node tools/fusion_worker.mjs --minutes 1 --cpu 95 --lanes 1 --python <py> --engine .\Tritium.exe --dir <tmp> --status <tmp>/s.json`.
- Release flow: bump src/types.h engineVersion, build, copy versioned exes, git add -f exes, tag vX, push, GitHub Releases API upload, bump main README + SUBENGINE_BUILDS via a main worktree.
- Main working dir: C:\Users\ihfie\Documents\Tritium (branch develop). Use git worktrees (temp) for main edits; never reset the main workdir.
