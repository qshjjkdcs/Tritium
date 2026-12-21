# Fusion — Deuterium + Xenon pipelines, shared scheduler, portable runtime (2026-12-21)

Builds on `docs/FUSION_TRITIUM_LOOP_2026-12-21.md`. This file records what was
integrated after the Tritium loop and what remains unverified.

## Deuterium (v2 pipeline)

Owner spec: §1 of `FUSION_FINAL_DECISIONS_2026-12-21.md`. CLI:
`node tools/deuterium_pipeline.mjs --out <model.json> [--report <report.json>]`;
pure Node built-ins, deterministic (byte-identical repeat runs), ~1.1 s.

- **Data provenance is explicit.** `tools/deuterium_sample_lichess.pgn` is 24
  public rated blitz games of the Lichess account `german11`, fetched
  2026-12-21 from the documented public API (sha256
  `333ee16f…a7635880`). 1,319 real move rows. This is one tiny convenience
  account, not representative data.
- Labels are deterministic **heuristic-v1** material/attack/PST/opening rules
  (none 787, tactical 472, positional 39, opening 21), not human annotation or
  teacher-engine evaluations. Exact rules are in `tools/deuterium_README.md`.
- 1,800 rows from 30 synthetic games (`sim-policy-v1`, seed 20261221) are
  flagged `isSimulated:true` and weighted 0.5; they never enter
  `validation.real`. No-real-data runs are labelled `simulated-only` and the
  loader can require real data.
- Model: lightweight pure-JS softmax GBDT, 29 features (22 pre-move + 7
  actual-move descriptors), 4 classes, 96 depth-2 trees (24 rounds × 4).
- **Real held-out result (4 games / 249 rows, grouped by whole game):**
  accuracy **0.694779** versus 0.594378 majority-class baseline; log loss
  **0.709599** versus 1.386294 uniform; Brier 0.413399; macro F1 0.340445;
  ECE 0.022131. Confusion matrix and per-class results are in
  `models/deuterium-model-v2.report.json`. The model predicts none/tactical
  reasonably but never predicts positional/opening on this holdout — those
  F1s are 0. This is agreement with heuristic labels on a tiny sample, not
  evidence of real coaching gains.
- Skill estimator: Glicko-1 (`tools/deuterium_skill.mjs`) with rating/RD,
  expected score, confidence interval, conservative rating and uncertainty-
  penalised difficulty target. Player profiles use separate schema
  `deuterium-player-profile` v1; simulated calibration games stay flagged in
  `provenance.simulatedGames`, never mixed into the global model.
- Shipped artifacts: `models/deuterium-model-v2.json` (deuterium-model-2.0.0,
  sha256 `719963e7…193a63`) + `.report.json`. Old v1 prototype model is
  untouched.
- Tests: `node --test tests/deuterium_pipeline.test.mjs` → 11/11 pass
  (determinism, provenance, grouped holdout, toy GBDT learning, loader/validator
  rejection, Glicko/profile separation, CLI).

## Xenon (search telemetry + policy)

Owner spec: §2. CLI:
`node tools/xenon_pipeline.mjs --out <policy.json> [--report <report.json>] --engine <Tritium.exe>`.

- Controlled fixed-position depth ladder on local Tritium, threads 1, hash 16,
  MultiPV 1. Default: 26 positions × two base→burst windows (4→6 and 6→8) plus
  deeper reference = **104 real UCI searches**, 1,356,703 nodes, ~0.66 s offline.
- Records board/FEN phase, base/extra budget, per-iteration scores, PVs, best
  moves, depth/nodes/nps/wall time, deltas, PV instability, candidate
  disagreement, convergence and cost. Labels derive from counterfactual
  base/burst/reference outcomes; negative benefit is possible (deeper is not
  assumed better).
- Policy: pure-JS GBDT (16 depth-2 trees, 112 nodes) with schema
  `xenon-policy` v1, modelVersion `xenon-policy-v1`, fallback stop, compact
  JSON loader/validator and deterministic predictor. Runtime features come
  only from the base trace. The checked-in model/report were regenerated with
  the final v0.1.62 engine; model sha256
  `F05C0CDD04D1729CEA85D37BE09D9669451E979BCCD37A5ABDEEFF7A935E927A`.
- **Position-disjoint held-out result (8 positions / 16 decision rows):**
  accuracy 0.5625 (same as always-stop; always-burst 0.4375), MAE 0.3808;
  predicted benefit 4.000 vs fixed-deep 4.250 vs oracle 5.250; captured 94.1%
  of fixed-deep benefit, regret 1.25; used 54,909 nodes vs fixed-deep 85,907
  (−36.1%) and fixed-base 21,419 (+156.4% extra), net benefit advantage +4.0
  vs fixed-base and −0.25 vs fixed-deep. Six wasted bursts and one missed
  burst are reported; small sample, depth mode only for the default artifact.
- In-process decision latency mean 0.2267 µs; feature extraction 0.3649 µs
  (precomputed vectors, excludes JSON load/UCI search/I/O).
- **No Elo is claimed.** No policy-enabled vs baseline match was run; labels
  use a deeper reference move as a proxy, not ground truth. Policy is a
  window-extension decision component not wired into Tritium time management.
  Fairness: both arms use the same local engine/options/permitted caps; no
  network, external engines, books, tablebases or competition-time telemetry.
- Tests: `node --test tests/xenon_pipeline.test.mjs` → 19/19 pass (labels,
  features, split, GBDT, validation/loader, CLI reproducibility, real engine).

## LLM-style methods and acceleration (v0.1.62)

`tools/fusion_training_methods.mjs` composes the existing helper modules into
the live Torch cycle: curriculum weights (endgame focus 1.5 with uniform
floor 0.2), prioritized replay importance weights from previous-cycle absolute
errors, auxiliary WDL BCE alongside searchCp MSE, adaptive task-loss weights
persisted across cycles, and warmup+cosine LR. `fusion_cycle.mjs` writes
sample weights and feedback; `fusion_torch_train.py` (metrics schema v2) uses
a precomputed sparse-index forward, weighted SUM objective with unchanged
gradient scale, separate raw MSE/WDL telemetry, per-row error export and
optional bf16 autocast. Measured: hard-example weight range 0.511–1.826 with
31/154 rows above median error; endgame mean weight 1.325 vs opening 1.005;
task weights evolved {1,0.1}→{0.98585,0.11415}→{0.96996,0.13004}; LR at
epoch 2 = 0.0009997986. On a 1,056-row timing batch precomputed indices cut
the train step 0.8831 s→0.4693 s (1.88x) at matching MSE (diff ~1e-8); bf16
was mildly faster there but slower on the real 88-row batch and slightly
changed loss, so default stays fp32. No strength/Elo claim; all candidates in
these method runs were rejected by the engine gate. Full details and controls:
`docs/FUSION_TRAINING_METHODS_2026-12-21.md`.

## Deuterium/Xenon methods and acceleration (v0.1.62)

`deuterium_gbdt.mjs` now pre-sorts each feature once (same tie order) and
filters the order per node/class; `trainGbdt` additionally supports label
smoothing and per-round `(1-p_true)^gamma` hard-example weighting.
`xenon_pipeline.mjs` pre-sorts features once in `trainGbdtModel`, accepts
validated sample weights, burst-positive weighting and per-tree residual
hard-example reweighting. Controls/results are in
`docs/FUSION_AUX_TRAINING_METHODS_2026-12-21.md`: Deuterium trainer median
959.2→262.4 ms (3.65x) with byte-identical trees; Xenon fit 0.562→0.310 ms
(1.82x) with exact model parity; full Xenon run remains telemetry-bound.
Holdout results were mixed and method defaults stay neutral; worker options
`--deuterium-label-smoothing`, `--deuterium-hard-example-gamma`,
`--xenon-hard-example-gamma`, `--xenon-burst-weight` and D class-weight/
subsampling forward and record `trainingMethods`. No Elo or default-model
strength improvement is claimed.

## Shared scheduler integration

`tools/fusion_worker.mjs` now starts Deuterium and Xenon once in the background
(if their scripts are present; disable with `--deuterium 0` / `--xenon 0`) and
runs Tritium self-play bursts/GPU cycles at the same time. All are descendants
of one `fusion_jobcap.exe` Job Object, so aggregate CPU is capped. Status JSON
`jobs.{tritium,deuterium,xenon}` records live state and final measured summary.
Deuterium and Xenon results are cached if both model and report are newer than
their scripts, so a restarted worker shows `completed-cached` rather than
recomputing identical outputs.

### Measured integrated run (fresh `.tmp-fusion/worker-integrated`, 4 lanes)

`--minutes 0.5 --cpu 95 --gpu 95 --lanes 4 --python <py> --engine .\Tritium.exe --batch-sec 6 --cycle-reserve-sec 6 --label-limit 128 --val-games 4 --val-movetime 20 --val-max-plies 60`

- Wall 30.2 s. **Deuterium completed in 1.658 s** concurrently with the first
  Tritium burst: mixed provenance, realRows 1,319, simulatedRows 1,800; real
  validation rows 249, accuracy 0.694779, logLoss 0.709599.
- **Xenon completed in 1.270 s** concurrently: 26 positions / 52 decisions
  (36 train, 16 held-out, 19 shouldBurst), 104 searches, 1,356,703 nodes,
  accuracy 0.5625, benefitAdvantageVsFixedBase +4.0,
  benefitAdvantageVsFixedDeep −0.25, costSavedFractionVsFixedDeep 0.3608,
  `eloMeasured:false`.
- Tritium: 11 games, 1,628 positions, 1 GPU cycle in 8.5 s: 124 unique labelled
  rows (101 train, 23 val), candidate `cand-0001` rejected
  (degenerate/4 draws), champion unchanged. Six new runs stayed pending for
  the next resumed session (honest checkpoint, not silently dropped).
- Job-accounted Fusion CPU during the integrated run: average 12.3%, max
  28.8% of machine (24 logical cores), cap 95% enforced. Total desktop CPU
  average 28.5%, max 68.5%. GPU probe max 1% util and VRAM peak 472 MiB (tiny
  bursty training; values are actual samples). RAM used ~35%.
- Resume run (same directory, --minutes 0.12, 2 lanes): Deuterium and Xenon
  `completed-cached`, cycles 1→2; the six pending runs from the first run were
  processed (pending 0), games/positions stayed 11/1,628 since total time only
  allowed the queued GPU cycle. No duplicate work.

## Portable runtime and clean-environment test

`node tools/package_fusion.mjs --out <folder> --version <ver>` builds:
`Fusion.exe` + `Tritium.exe` (same binary), bundled `node.exe` from the build
machine, only transitively imported worker modules, `fusion_jobcap.exe`,
worker Python trainer scripts (not PyTorch), base `net89perm.bin`, bundled
Lichess sample PGN, Deuterium/Xenon pipelines, README and GPU setup guide.
`Compress-Archive` turns the folder into the release ZIP.

Clean-environment tests performed with PATH stripped to `C:\Windows\System32;C:\Windows`
and no FUSION_PYTHON, cwd at the extracted portable folder, invoking only the
bundled `node.exe` and `Tritium.exe`. An integrated folder check with
`--cpu 65 --gpu 0 --gpu-cycle 0 --lanes 2` (0.15 min): **5 games, 589 positions,
completed**; jobcap `enforced:true`, observed CPU avg 8.9% / max 18.6% against
the 65% cap; status honestly says `tritium-selfplay-only` / `gpuCycle:disabled`;
**Deuterium completed in 1.617 s** (0.694779 real-holdout accuracy) and
**Xenon in 1.540 s** (0.5625 held-out accuracy, 26 positions) using only the
bundled runtime. The final extracted `Fusion-runtime-0.1.62.zip` was then
rechecked in the same stripped environment (`--cpu 70 --gpu 0 --gpu-cycle 0
--lanes 1`): state completed, 1 game, cap enforced, Deuterium and Xenon both
completed, Xenon report engine `Tritium 0.1.62`. This proves no system Node or tools copy is needed for
self-play data generation and the two lightweight trainers. GPU NNUE training still
requires the user's Python+PyTorch (guided in `FUSION_GPU_SETUP.md`, pointed
to by `FUSION_PYTHON`); without it the worker does not fake GPU work.

## Compatibility with ChatGPT's Fusion settings graphics

ChatGPT's redesigned Fusion settings page (pushed in PR #99 / v0.1.58) was
merged into this branch and verified against the Fusion worker in this tree;
the combined release is v0.1.62. Preview:
`docs/screenshots/fusion-settings-v0.1.62.png`.

- New UI: one page with CPU 1-95%, GPU 0-95%, session 5-120 minutes;
  mouse drag, Tab/arrow/Home/End; Start/Pause/Stop; values locked while
  running.
- The page launches the worker in a GUI-owned Windows Job Object (`a.fusJob`,
  `KILL_ON_JOB_CLOSE`, hard CPU cap CpuRate=cpu*100); Stop/Pause/close/time
  limit terminate the whole process tree. ChatGPT's fake-worker GUI test
  verifies the 6500 cap at CPU 65, child process in the same job, argument
  forwarding and termination.
- **Argument compatibility verified with the real worker:** the UI passes
  `--minutes 30 --cpu 65 --gpu 80 --gpu-cycle 1 ... --lanes 12`; worker
  parses all of it. With GPU slider 0 it passes `--gpu-cycle 0` and omits
  `--python`; worker now records `gpuBudgetPct:0` and reports
  `gpuCycle:"disabled"` / `tritium-selfplay-only` while Deuterium and Xenon
  still run. An end-to-end run through an outer 65% Job Object with
  `--cpu 65 --gpu 0 --gpu-cycle 0 --lanes 1` completed with outer and inner
  caps enforced, 1 game / 200 positions, and Deuterium/Xenon both completed.
- **Bundled Node compatibility:** `startFusion()` now prefers
  `dir/node.exe` when present (portable ZIP) and falls back to `node` on PATH
  (source checkout / synthetic GUI test). The desktop still resolves sibling
  `Tritium.exe` for the UCI engine when named `Fusion*.exe`.
- **Progress compatibility:** ChatGPT's page reads the first 4096 bytes of
  `fusion-status.json` for `"games"`. The worker status was reordered so
  `cycles`, `games`, `positions` are serialized before the now larger
  `jobs` object; measured `"games"` is at byte 192, inside the GUI buffer.
  Worker writes remain atomic, so the GUI never parses a partial file.
- **Nested job compatibility:** UI job -> worker's `fusion_jobcap.exe` nested
  job -> lanes/trainer/engine children. The nested wrapper succeeded in the
  compatibility run and reported job-accounted CPU max 14.1% against the 65%
  cap. (If jobcap helper is absent, the GUI's own job still enforces the cap;
  worker honestly marks helper enforcement unavailable.)
- **Tests after integration:** ChatGPT's updated `tests/deuterium_home.cpp`
  passed against the merged sources and final binary (sliders, keyboard,
  fake-worker launch, Job Object query, Stop tree kill); the browser download
  test hash was updated to the final v0.1.62 binary
  `4DF9C20DC36034842E1C1C9C9E328FC0F2004FFB2E9C18FFF176C01C63E0AE1C`.
  `docs/SUBSYSTEM_HOMES.md`'s statement that GPU percentage enforcement
  remains in development matches `gpuBudgetEnforced:false`.

## Remaining gaps

- No real neural candidate has passed the paired-bootstrap gate yet; registry
  promotion/rollback is unit-tested.
- Validation gate is deliberately conservative and statistically underpowered
  at 4–8 games; reports expose `plannedPairs` (~1,000+).
- GPU compute/VRAM budget is reported but not enforced as a hard cap;
  `gpuBudgetEnforced:false`.
- Tritium bursts and GPU cycles are sequential; aggregate self-play throughput
  is lower than the pure self-play E8 baseline when GPU cycles run. Overlap or
  smarter batching is the next efficiency experiment.
- Xenon policy is not wired into engine move-time decisions, and no Elo claim
  exists. Deuterium's real sample/labels are small and heuristic.
- Portable ZIP clean-env test was self-play only; PyTorch CUDA availability in
  a freshly installed Python environment was not re-tested by the package.
- GPU dependency installer is a guide (`FUSION_GPU_SETUP.md`), not an
  automated installer.
