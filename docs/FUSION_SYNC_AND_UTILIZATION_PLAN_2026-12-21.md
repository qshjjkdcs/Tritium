# Fusion — utilization control, automatic sync, and separate sub-engine training (owner goal, 2026-12-21 ~20:15 NZDT)

Owner: fix CPU/GPU utilization holding target; build fully automatic sync/upload so training counts;
keep Deuterium and Xenon training separate from the main Tritium engine. Do not stop until fixed
and verified. Goal id `goal-33544d21-67a1-4345-926e-7e4f736afd94` (active).

## Facts measured (v0.1.75 test, 12 lanes, 95/95, RTX 5060 Laptop + Ryzen AI 9 HX 370, 24 logical CPUs)

- UI v0.1.77 (live lines): `CPU now 82.9% | avg 46.3% | peak 89.1% | Fusion worker 52.0%`;
  another frame `CPU now 94.1% | avg 62.2% | peak 100.0% | Fusion worker 55.5%`.
- External 60 x 250 ms sample with only the test worker: CPU min 5 / avg 24.6 / max 89 (includes
  non-worker OS load); worker's Job Object stats: observedMaxPct 71.1, observedAvgPct 19.8.
- External nvidia-smi 60 x 250 ms: GPU max 10%, avg 0.4%, nonzero 5/60. Trainer per cycle:
  12 epochs, 147 rows in build-up cycle -> 2.27 s trainSec, backend cuda,
  NVIDIA GeForce RTX 5060 Laptop GPU.
- Status: `backend: cuda`, `gpuCycle: idle/done`, cycles advance, gpuLoss ~0.13–0.26 (GPU work is real).
- Earlier v0.1.74 with user's stale bundle: status showed lanes 16 although UI passed 24; the old
  embedded worker (v0.1.68) clamped lanes 16. v0.1.75+ bundle now carries current tools (clamp 32)
  and UI passes 12 lanes again.

## Root causes of "utilization keeps dropping from target"

1. The CPU 95% Job Object setting is a hard **ceiling**, not a regulated setpoint. Actual use is
   workload-bound: self-play burst -> (CPU-heavy) -> stop lanes -> GPU label/train/validate (mostly
   idle CPU, validation games light) -> burst again. Averaged over time it is far under 95%.
2. Two nested CPU rate limits: the UI applies a Job Object CPU hard cap (KILL_ON_JOB_CLOSE too),
   then the worker auto-wraps itself in `fusion_jobcap.exe --percent 95` again (no `--cap-enforced`
   passed by the UI). Nested job CPU rate control can give an effective lower/variable ceiling.
3. Lane count 12 on 24 logical CPUs does not saturate; 24 lanes without a working controller
   oversubscribes/oscillates. The stale bundle made earlier changes not take effect.
4. GPU training is real but very short: ~1.9–2.3 s of 12 epochs per cycle (CUDA), then idle.
   Worker nvidia-smi probe is immediately (>=900 ms) sampled and loses the burst; `gpuUtilPct`
   was therefore always 0 and Task Manager's default 3D graph does not show CUDA.
5. Deuterium/Xenon background pipelines run inside the same worker/process/status and can add
   CPU work and compete for the same budget; their training is currently mixed into the same
   Tritium scheduler narrative even though their models are separate files.

## Part A — closed-loop utilization controller (workstream)

- Single CPU authority: one Job Object hard cap for safety; remove duplicate/nested 95% cap
  (UI passes cap-enforced/report or stops setting its own CPU rate while keeping kill-on-close).
- Feedback controller in worker: measure total CPU utilization every ~250–500 ms; adapt number
  of self-play lanes (and/or sleep/batch) toward the target (95%) with bounded changes and
  hysteresis; also keep work available during the GPU cycle (self-play overlap/pipeline buffer).
- GPU: increase useful GPU work per cycle (larger batch/epochs via a GPU-target controller or
  more frequent cycles; measure trainer trainSec and nvidia-smi utilization at <=100 ms in trainer)
  so GPU is meaningfully busy, not a 2 s spike. Do not claim compute enforcement: GPU number is
  a target/telemetry, not a hard cap.
- Telemetry: worker samples nvidia-smi at <=250 ms or trainer records burst peak; expose target,
  current, avg, peak and "at target / below target / at cap" in fusion-status.json and the UI.
- Verification: 5+ minute run, external 250 ms samples: report min/avg/max for CPU and GPU vs target,
  and jobcap CPUTime; fix until the controller demonstrably holds near target. No relabel-only.

## Part B — automatic sync/upload path (workstream)

Current: no sync exists. Fusion only writes local `fusion-runs/`. Tritium engine plays with
`net89perm.bin`; only validation passes `EvalFile=active.bin`. All Tritium candidates so far were
rejected (cand-0010: score 0.5625, Elo +43.7, 95% CI [0,137] → "lower-bound-not-above-zero").
So training does not yet improve the engine.

Design:
- Remote store: GitHub public repo `qshjjkdcs/Tritium` using a dedicated release tag `fusion-sync`
  (prerelease, not Latest) as the shared bucket. Public HTTPS download; upload needs a user token.
  Auth: `GH_TOKEN`/`GITHUB_TOKEN` env or `gh auth token`; never stored in exe/repo/logs.
- Namespaces (separate pipelines, required by Part C):
  - `tritium-nnue-<id>.bin` + `tritium-manifest.json` (main engine NNUE candidates/champions)
  - `deuterium-<id>.json` + `deuterium-manifest.json` (human skill/mistake model)
  - `xenon-<id>.json` + `xenon-manifest.json` (search policy/allocation model)
- Upload automatically after a successful cycle: manifest (pipeline, kind, sha256, size, base/champion,
  validation summary, createdAt) then asset. Verify sha256 after upload. Keep history by content id.
- Pull automatically at worker start and before cycles: fetch manifest, sha-verify, then:
  - Tritium: foreign candidates go through the local validation gate before promotion; a remote
    champion with a newer hash is considered as candidate and must pass validation. Never trust
    an uploaded blob by itself.
  - Deuterium/Xenon: applied only to their own pipeline model/registry/validator, never to the
    Tritium NNUE dataset or active.bin.
- Engine wiring: after a Tritium promotion, the engine must actually load the champion. Options:
  copy promoted active net to the engine EvalFile path the GUI/engine uses, or have the Tritium
  UCI engine prefer `fusion-runs/nnue/active.bin` when present (implement + verify loaded net hash).
  Default net89perm.bin stays the base.
- End-to-end local test: dir A worker trains → auto uploads; fresh dir B worker pulls → validates
  → promotes (or declines) → engine loads verified champion. Report honest "one physical machine".
- Data needed: unique run directories for A/B; measure upload/download; document token setup.

## Part C — Deuterium/Xenon separation (design decisions)

- They remain separate job categories with own data/features, trainers, model files, registries,
  checkpoints, validation criteria, status/summary and sync namespace:
  - Deuterium: human mistake + skill model (`fusion-runs/nnue/deuterium-model.json`, skill
    estimator data); never merged into Tritium NNUE train set.
  - Xenon: search telemetry/policy (`fusion-runs/nnue/xenon-policy.json`); never merged.
- Shared: Tritium engine binary/core and the resource budget only. The Trtium NNUE cycle writes
  only stateDir (`registry.json`, active.bin etc), never D/X model files.
- Scheduler must report and budget their work separately; D/X training must not be presented as
  part of the main engine NNUE training.

## Immediate next actions

1. Finish v0.1.77 release assets (3 missing: Fusion-0.1.77.exe, Fusion-Blackwell-0.1.77.exe,
   Fusion-Ada-0.1.77.exe) and main links.
2. Implement single CPU cap + adaptive lanes + overlap-during-cycle; measure.
3. Implement sync module + engine load path + separate namespaces; test two directories.
4. Update version, docs, release; record measured evidence here.
