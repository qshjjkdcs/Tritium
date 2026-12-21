# Fusion — complete Tritium training loop (2026-12-21)

This milestone implements the approved Tritium pipeline end to end:
self-play → cumulative position store → searchCp teacher labelling → CUDA/CPU
incremental NNUE training with validation loss → checkpoint → reload check →
real engine champion-vs-candidate matches → promote or reject in an immutable
registry with rollback. The desktop Fusion settings page (ChatGPT's redesigned
sliders) launches the worker under a Windows Job Object CPU cap and reads
elapsed/game progress from the worker's status file; the full telemetry and
all-three-job summaries remain in `fusion-status.json` as documented below.

## Components

| Piece | Purpose |
| --- | --- |
| `src/nnue.cpp`, `src/ucioption.cpp` | Runtime UCI `EvalFile` option. Validates exact NNUE size (30,905,920 B), loads external raw weights, prints `info string EvalFile loaded/failed`, keeps previous weights on failure. |
| `tools/fusion_registry.mjs` | `fusion-nnue-registry-v1`: base seed, immutable candidate artifacts with SHA-256, pending/champion/rejected/retired/rolled-back states, atomic `active.bin` switch, chained rollback, audit decisions. |
| `tools/fusion_torch_train.py` | Uses train/val split rows, mean per-row losses, CUDA with CPU fallback, deterministic seed, epoch history, checkpoint envelope (`fusion-torch-checkpoint-v1`) with epoch count and metrics; legacy plain checkpoints resume too. Emits one `FUSION_METRICS` JSON line. |
| `tools/fusion_cycle.mjs` | Multi-run batch cycle, deterministic per-cycle label sampling budget spread across runs, canonical-position de-duplication across runs, cumulative labelled store with train/val/test split, `trainer.pt` resume, candidate reload check (excluding degenerate `split`), registry validation. |
| `tools/fusion_label_search.mjs` | Added optional `--eval-file` so teacher labels can use the current champion net. |
| `tools/fusion_verify_candidate.py` | Shape/finiteness/reload check using numpy trainer forward; reports max/mean absolute eval change over up to 64 held-out-first positions. This is not a strength claim. |
| `tools/fusion_validate.mjs` | Engine A = champion (`EvalFile=active.bin`), Engine B = candidate (`EvalFile=artifact`), alternating colours, at least 4 even games, default 8 games × 30 ms. Applies existing paired-bootstrap lower-bound gate (`promotion_gate.mjs`). Writes `fusion-validation-v1` report and match JSON/log, then promotes or rejects. |
| `tools/fusion_worker.mjs` | Parent orchestrates self-play bursts (lane processes) then GPU cycles; cumulative progress/processed-run checkpoints; live status `fusion-worker-status-v2`. |
| `tools/fusion_jobcap.cpp/.exe` | Windows Job Object hard CPU rate cap (`JOB_OBJECT_CPU_RATE_CONTROL_ENABLE|HARD_CAP`), `KILL_ON_JOB_CLOSE`, whole process tree. Writes applied percentage and periodic Job accounting (`cpuTime100ns`, wall ms, active processes). |
| `src/deuterium_gui.cpp` | Fusion Training settings page: CPU/GPU/session sliders, keyboard and drag support, Start/Pause/Stop, status/elapsed/games. Launches bundled or PATH `node` directly inside a GUI-owned Job Object (`KILL_ON_JOB_CLOSE` + CPU hard cap), passes `--minutes --cpu --gpu --gpu-cycle`, uses matching sibling `Tritium.exe`; worker's own jobcap wrapper adds accounting/telemetry. |
| `tools/package_fusion.mjs` | Portable runtime folder: node.exe + only transitively imported worker modules + jobcap + python trainer sources + base net + both entry exes. |

## Verified behaviour (measured on 2026-12-21, RTX 5060 Laptop, Ryzen AI 9 HX 370)

### Runtime EvalFile

- `tests/fusion_evalfile.test.mjs` passes: the option is advertised; loading an
  identical external net produces the same search score/static eval as the
  embedded net; a malformed 10-byte file prints `EvalFile failed` and leaves
  weights unchanged; a net with all L3B biases raised by 0.05 raises static eval
  as expected and changes depth-7 search output; a second failed reload keeps
  that external net.
- Earlier UCI conformance suite: 22/22 after the option was added.

### Full loop smoke (4 lanes, short cycles, fresh directory)

Command shape: `node tools/fusion_worker.mjs --minutes 1 --cpu 95 --lanes 4 --python <py> --engine .\Tritium.exe --dir <dir> --status <dir>\status.json --batch-sec 8 --cycle-reserve-sec 7 --label-limit 128 --val-games 4 --val-movetime 20 --val-max-plies 60`.

- Wall 66.4 s; 19 actual games; 2,500 self-play positions; 3 completed GPU
  cycles; no remaining pending runs.
- Cycle 1: 125 new unique rows, 98 train / 27 val; epoch 1; train loss 0.13877,
  val loss 0.11948; candidate rejected.
- Cycle 2: 122 new rows, cumulative 178 train / 69 val; epoch 2; train loss
  0.21422, val loss 0.14099; rejected.
- Cycle 3: 119 new rows, cumulative 297 train / 69 val; epoch 3; train loss
  0.16398, val loss 0.11814; `cand-0003` rejected (degenerate bootstrap sample,
  4 draws at 4 games × 20 ms). `active.bin` and champion stayed
  `base-b7aba5233904` (SHA-256 `b7aba523…`).
- Job Object enforced flag present; accounted Fusion CPU average in a shorter
  probe was far below the 95% cap. GPU VRAM peaked at ~642 MiB; GPU `nvidia-smi`
  samples stayed low because each torch step is only ~0.2–0.5 s and sampling is
  0.9 s. We record null rather than inventing a GPU utilisation number when the
  probe is unavailable.

### Resume

A second invocation on the same directory (`--minutes 0.25 --lanes 2`) without
deleting state:

- Games 19 → 23; positions 2,500 → 2,938; cycles 3 → 4.
- Trainer resumed at epoch 4 from `trainer.pt`; cumulative rows 389 train /
  94 val; train loss 0.12796, val loss 0.09031; 690.79 rows/s; backend CUDA.
- `cand-0004` evaluated in 2.74 s (4 games): candidate score 0.625, Elo point
  estimate +88.7, 95% bootstrap lower bound 0 → rejected (`lower-bound-not-above-zero`).
  This is a non-degenerate but statistically inconclusive result; no promotion
  was claimed. The strong 1-game/4-pair swing is far below the bootstrap's
  own `plannedPairs` estimate (~1,186), which the report exposes.

### 12-lane run with default validation settings (pre-job-accounting status)

`--minutes 1 --cpu 95 --lanes 12 --label-limit 256`, default 8 games × 30 ms ×
100 max plies:

- Wall 80.9 s, 52 games, 6,482 positions, 2 cycles. Cycle 1 had 245 new rows
  (195 train, 0 val); cycle 2 added 242 rows yielding 400 train / 37 val.
  Train loss 0.43949 → 0.27746, val 0.20462 at epoch 2.
- Candidate `cand-0002`: 8 games, candidate score 0.5625 (1 win, 7 draws),
  Elo point estimate +43.66, 95% bootstrap interval [0, 136.97] → rejected.
- Total system CPU sampled max 99.8% (the machine total, not just Fusion) so
  this run is **not** used as cap evidence. Use `telemetry.fusionCpu*` job
  accounting for cap evidence in later runs.

### Windows CPU cap probe

`node tools/fusion_cpu_probe.mjs --percent N --seconds 6 --stats probe.txt`
(busy worker threads on 24 logical cores through `tools/fusion_jobcap.exe`; final Job accounting):

- Cap 50%: actual aggregate job usage 50.4% of machine over 6.2 s (75.1 CPU-s).
- Cap 95%: actual aggregate job usage 87.3% over 6.19 s (129.7 CPU-s) — below
  the cap; Node worker threads did not drive every core to the limiter.
- `fusion_worker` exposes Job-accounted `fusionCpuUtilPct`, average and max
  separately from total system `cpuUtilPct`, so a busy desktop cannot be
  mistaken for Fusion usage. The `enforced` flag is only true after reading the
  jobcap report with matching percent.

### Validation / registry tests

`node --test tests/fusion_registry.test.mjs`: 4/4 pass — base/active recovery,
rejection never changes champion, two-step promotion/rollback chain, malformed
candidate/state rejection. A bug that cleared the previous champion's
`previousChampion` on rollback was caught and fixed by this test.

## Current limitations / next steps

- Promotion path is covered by registry unit tests but no real candidate has
  yet cleared the statistical gate, so no promoted neural champion exists.
- Worker self-play bursts and GPU cycles are currently sequential; 12-lane
  smoke completed only 52 games in 80.9 s versus 130/69 s for pure self-play.
  Follow-up efficiency work should overlap safe GPU preparation/training with
  lanes or reduce validation overhead without weakening the gate.
- GPU budget percentage is recorded (`gpuBudgetPct`) but not yet enforced as a
  hard VRAM/compute cap; `gpuBudgetEnforced` is explicitly false.
- Deuterium/Xenon real pipelines and scheduler integration are in progress.
- Standalone folder runtime has a clean-environment self-play smoke passing
  with PATH stripped to System32 and no FUSION_PYTHON; GPU training still
  requires the user's Python+PyTorch installation via FUSION_PYTHON.
