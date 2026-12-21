# Tritium Fusion — handoff / implementation status (2026-12-21, v0.1.62)

Authoritative specs: `docs/FUSION_FINAL_DECISIONS_2026-12-21.md`,
`docs/FUSION_ULTRA_EFFICIENT_ARCHITECTURE_2026-12-21.md`,
`docs/TRITIUM_TRAINER_PLAN.md`. This file supersedes the after-round-146 handoff;
details/evidence: `docs/FUSION_TRITIUM_LOOP_2026-12-21.md`,
`docs/FUSION_INTEGRATION_2026-12-21.md`.

## Released state (v0.1.62)

- Desktop home is the previous clean Tritium look **with ChatGPT's merged
  graphical work**: verified attached plugin faces animate inside the wobbly
  ring (monochrome standard faces; green Fusion, red Xenon), look at the
  pointer, per-subsystem dotted waves, shared cross-folder attachment state,
  Xenon Settings, and a new Fusion **Training settings** page (CPU 1–95%,
  GPU 0–95%, session 5–120 min sliders; drag/keyboard; Start/Pause/Stop;
  live elapsed/games and process-tree Job Object supervision).
- Engine version `0.1.62`. Runtime UCI `EvalFile` option is present in
  `src/nnue.cpp`/`src/ucioption.cpp`. UCI conformance 22/22.
- Tritium **Configure settings → Plugins** now omits per-plugin taglines and
  omits **Fusion entirely** (not a plugin; plugin count is 7). Deuterium and
  Xenon keep their normal Attached/Available pills; only Protium, Helium,
  Beryllium, Boron and Argon show neutral `Coming soon`. Roots are vertically
  centred. `docs/screenshots/tritium-plugins-v0.1.62.png` is the rendered check.
- LLM-style trainer integration (`docs/FUSION_TRAINING_METHODS_2026-12-21.md`):
  curriculum phase weights + prior-error prioritized replay weights,
  auxiliary WDL loss, adaptive task-loss weights, warmup+cosine LR, stored
  hard-example feedback, precomputed sparse indices and optional bf16 autocast
  (off by default after small-batch measurements). Worker/cycle reports expose
  `trainingMethods`, raw MSE/WDL, task weights and LR.
- Deuterium/Xenon LLM-style methods + acceleration
  (`docs/FUSION_AUX_TRAINING_METHODS_2026-12-21.md`): both GBDTs now sort each
  feature once and filter per node (identical trees; Deuterium trainer median
  959→262 ms =3.65x, Xenon fit 0.562→0.310 ms =1.82x). Opt-in methods are
  wired into CLI/worker: Deuterium label smoothing + focal-style hard-example
  weighting, Xenon burst-positive weighting + residual hard-example mining.
  Defaults remain off/neutral because holdout effects were mixed (see doc);
  method flags are recorded in reports and `jobs.*.trainingMethods`.
- Concurrent En Croissant work is also in this release lineage: the attach tile
  registers **Tritium only** as the external engine; Deuterium and the other
  plugins are sub-engines inside Tritium. The earlier Deuterium piped-stdin
  engine entry was reverted in the latest correction (see
  `docs/EN_CROISSANT_INTEGRATION.md`).
- GitHub release assets: the four versioned desktop exes plus the portable
  Fusion runtime ZIP. `main` docs/Pages updated to v0.1.62 (do not reset the
  main worktree).

## Implemented and measured

### Tritium loop
`src/nnue.cpp`, `tools/fusion_registry.mjs`, `tools/fusion_torch_train.py`,
`tools/fusion_cycle.mjs`, `tools/fusion_label_search.mjs`,
`tools/fusion_verify_candidate.py`, `tools/fusion_validate.mjs`,
`tools/fusion_worker.mjs`.

- Multi-run cycle: label budget spread across runs, canonical-position dedup,
  cumulative train/val/test store, Torch train/val mean losses (CUDA + CPU
  fallback), checkpoint envelope with epoch/history and legacy resume,
  candidate reload check, real UCI champion-vs-candidate matches via runtime
  `EvalFile`, paired-bootstrap gate, immutable artifact registry with
  promotion/rejection/chained rollback.
- Measured 4-lane 1-min smoke: 19 games, 2,500 positions, 3 cycles, train loss
  0.1388→0.2142→0.1640, val loss 0.1195→0.1410→0.1181; all candidates rejected
  and champion remained `base-b7aba5233904`.
- Resume: epoch 3→4, rows 297→389 train /69→94 val, train loss 0.12796,
  val loss 0.09031; `cand-0004` score 0.625, Elo +88.7, 95% bootstrap [0,190.8]
  → rejected, not promoted. No candidate has yet cleared the statistical gate.
- 8-game validation default takes ~17 s wall in the 12-lane run; all-draw or
  zero-variance samples are honestly labelled degenerate and rejected.
- Telemetry `fusion-worker-status-v2`: games, positions, pos/s, elapsed/remaining,
  cycles, backend, trainer train/val loss, epoch, rows/s, checkpoint, candidate,
  dataset counts, last validation, active champion, per-job status. CPU/RAM/GPU
  sampled from os.cpus deltas, os memory and nvidia-smi; job CPU separately from
  Job accounting (`fusionCpu*`). Never fabricated; unavailable probes are null.

### Windows CPU cap
`tools/fusion_jobcap.cpp/.exe` creates a Job Object hard cap
(`ENABLE|HARD_CAP`, CpuRate=percent*100, KILL_ON_JOB_CLOSE), assigns the child
suspended, resumes, polls Job accounting. CPU accounting probe
(`node tools/fusion_cpu_probe.mjs --percent 50 --seconds 6`): 50.4% actual
aggregate vs 50 requested; at 95: 87.3% (24 worker threads did not saturate).
Desktop Fusion creates its own outer Job Object and launches the bundled/PATH
`node` worker; the worker auto-wraps with `fusion_jobcap.exe` for accounting
(nested job verified; outer+inner enforced).

### Deuterium
`tools/deuterium_*.mjs`, `models/deuterium-model-v2.json`, report,
`tools/deuterium_README.md`. 24 real public Lichess blitz games of `german11`
(1,319 rows, heuristic labels: none 787/tactical 472/positional 39/opening 21)
plus 1,800 clearly flagged simulated rows (weight 0.5, never in validation.real).
Pure-JS softmax GBDT: 29 features, 96 depth-2 trees; real grouped holdout 249
rows: accuracy 0.694779 vs 0.594378 majority, log loss 0.709599 vs 1.386294
uniform; positional/opening recall 0 (honest caveat). Glicko-1 estimator + RD/
CI/difficulty target + separate player-profile schema. 11/11 tests pass.

### Xenon
`tools/xenon_pipeline.mjs`, `tools/xenon_policy.mjs`,
`models/xenon-policy-v1.json`, `tools/xenon_default_report.json`.
Default 26 positions, 52 labelled decisions, 104 real UCI searches (~0.66 s).
GBDT 16 depth-2 trees /112 nodes, schema `xenon-policy` v1, compact fallback
stop. Position-disjoint heldout 8 pos/16 rows: accuracy 0.5625 (=always-stop),
benefit 4.0 vs fixed-deep 4.25 / oracle 5.25, captured 94.1%, nodes 54,909 vs
85,907 (−36.1%), benefit advantage vs base +4.0, vs fixed-deep −0.25; decision
  latency mean 0.2267 µs. **Elo not measured**; policy not wired into engine;
depth mode only for checked-in model. 19/19 tests pass. Model regenerated with
  v0.1.62 engine, sha256 `F05C0CDD…35E927A`.

### Shared scheduler
Worker starts Deuterium and Xenon concurrently with the first Tritium burst
under the same CPU cap. `--deuterium 0` / `--xenon 0` disable. Status
`jobs.{tritium,deuterium,xenon}` holds summaries; cached artifacts newer than
tools show `completed-cached` on resume. Measured 30.2 s fresh run: Deuterium
1.658 s, Xenon 1.270 s, Tritium 11 games/1,628 positions/1 cycle (rejected
cand-0001, 6 runs pending). Job CPU avg12.3%/max28.8%; GPU probe max1%, VRAM
peak472 MiB. 0.12-min resume reused D/X cache, processed 6 pending runs,
cycles 1→2. 43 targeted Node tests pass; final GUI tests
`tests/deuterium_home.cpp`, `tests/tritium_home.cpp`,
`tests/plugin_connections.cpp` pass.

### Portable runtime
`node tools/package_fusion.mjs --out <folder> --version 0.1.62` → bundled
node.exe + only transitive worker modules + Fusion/Tritium exes + jobcap +
base net + Python trainer scripts + Deuterium/Xenon modules and sample PGN.
Clean-env with PATH=`System32;Windows`, no FUSION_PYTHON, cwd package:
bundled node ran an integrated pre-release folder smoke with **5 games / 589
positions**, GPU0 -> tritium-selfplay-only, Deuterium and Xenon both completed
(1.6 s/1.5 s). The final extracted `Fusion-runtime-0.1.62.zip` was rechecked
(CPU70, GPU0, 1 lane): 1 game completed, Deuterium+Xenon completed, jobcap
enforced, Xenon report engine `Tritium 0.1.62`. ZIP is the
`Fusion-runtime-0.1.62.zip` release asset. `FUSION_GPU_SETUP.md` guides
optional Python/PyTorch CUDA setup.

## Remaining / next experiments

1. No promoted neural candidate yet. Gate is underpowered at 4–8 games
   (`plannedPairs` often ~1,000+); evaluate more games or sequential testing
   without weakening statistical honesty. Confirm real promotion path in a
   controlled integration test.
2. Self-play bursts and GPU cycles are sequential; 12-lane smoke was 52 games/
   80.9 s vs pure-self-play E8 130/69 s. Try overlapping label/training with
   lanes, batching validation, or larger label budget, measuring aggregate
   useful throughput. Current CPU cap is proven; GPU cap is only reported
   (`gpuBudgetEnforced:false`). Consider `torch.cuda.set_per_process_memory_fraction`
   for VRAM budget, without claiming compute cap.
3. Tritium frozen-net promotion still doesn't build a new engine binary; active
   champion is used through `EvalFile` by worker self-play/label/validation
   only. Desktop playable Tritium still embeds net89perm.
4. Xenon policy is not connected to UCI allocation; Elo/strength must be
   established through paired controlled matches before any claim or default.
5. Deuterium training is heuristic-label, small one-account sample; no coaching
   outcome trials yet. Difficulty mapping to live Tritium levels uncalibrated.
6. Portable ZIP clean-env test used no Python; PyTorch CUDA setup in a clean
   installed Python was not re-exercised by the package. Bundled zip ~?MB.
7. `BENCHMARKS/uci_conformance.json` in working tree was already dirty before
   this session; do not include it accidentally. Use temp cwd for conformance.

### Play games shortcut removal (v0.1.62, latest build)
- Tritium **Configure settings → Deuterium** no longer offers the `Play games` shortcut (and its `A_PRACTICE` action was removed). The single `Open Deuterium` / `Manage Deuterium` button remains; opening it never injects a practice/calibration game session. Deuterium's own practice app UI is unchanged.
