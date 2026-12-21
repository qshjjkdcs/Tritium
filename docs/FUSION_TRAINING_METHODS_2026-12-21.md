# Fusion — LLM-inspired training methods and acceleration integration (2026-12-21)

This milestone wires existing training-acceleration helpers into the **actual**
Fusion Tritium cycle and Torch trainer. It follows the register rule: integrate a
selected compatible set first, measure, keep advanced options explicit, and do
not claim Elo/strength from training loss alone. The full 45-technique register
is not enabled; this is a controlled first integration.

## What is active in the default cycle

| Technique / acceleration | Existing helper | Where it acts | Measured evidence |
| --- | --- | --- | --- |
| Curriculum-aware sampling | `curriculum_weights.mjs` | `fusion_training_methods.mjs` computes per-row phase weights; default focus endgame 1.5, uniform floor 0.2 | Cycle 2 weights by phase: opening mean 1.005, middlegame 0.907, endgame 1.325 (all 154 rows retained, mean weight 1.0) |
| Prioritized replay / hard-example mining | `replay_priorities.mjs` | Previous cycle's per-row absolute eval errors (from trainer `--errors-out`) become capped importance weights; alpha 0.6, beta 0.4, uniformFraction 0.1 | Cycle 2: 64 stored-error rows, 31 hard rows, weight range 0.511–1.826, mean 1.0; feedback rows 64 →154 →314 across cycles |
| Auxiliary WDL objective | `auxiliary_targets.mjs` target convention / PyTorch BCE | Trainer optimises weighted searchCp MSE + `wdl_weight × BCE(target)`; `target` comes from self-play outcome (side-to-move WDL) | First cycles: train MSE 0.21389, WDL BCE 0.74208 at searchCp-only start; cycle with val: val MSE 0.06551, val WDL 0.70154 |
| Adaptive loss weighting | `adaptive_loss_weights.mjs` | `fusion_cycle.mjs` adapts task weights after validation and persists `loss-weights.json`; next cycle consumes it | After cycle 2: used {eval 1.0, wdl 0.1} → next {eval 0.98585, wdl 0.11415}; cycle 3 consumed those and produced {eval 0.96996, wdl 0.13004} |
| Warmup + cosine adaptive LR | `warm_start.mjs` | `fusion_cycle.mjs` computes each cycle's epoch LR from checkpoint epoch; default base 1e-3, warmup 1, total 100, min fraction 0.2 | Cycle 1 epoch0 LR 0.001; cycle2 epoch1 LR 0.001; cycle3 epoch2 LR 0.0009997986 (step-2 decay) |
| Precomputed sparse feature indices | new in `fusion_torch_train.py` | Feature index lists/GPU tensors, bucket row indices, targets, weights and WDL masks are built once per run instead of every epoch | 1,056-row batch: train step 0.8831 s → 0.4693 s (**1.88x** for training step); total process 2.934 s → 2.125 s (1.38x); mean MSE 0.188863812 → 0.188863799 (numerically equivalent). On 88 rows no gain (0.738 s → 0.746 s), as expected for tiny batches. |
| Dataset dedup / label reuse / checkpoint resume / background D+X | existing cycle, registry, scheduler | Already in v0.1.59; extended cycle reuses cumulative positions and cached models | Prior documented runs; no re-labelling of canonical positions. |
| Optional bf16 autocast | PyTorch autocast | `--amp bf16` only on CUDA; default **off** | 1,056 rows: train 0.4142 s vs 0.4693 s fp32 (~12% faster) but MSE drift 0.00042; 88 rows ×5 epochs slower (2.722 s vs1.944 s total). Negative for small batches → not enabled by default. |

Additional training inputs are exposed in cycle reports and worker status:
`trainingMethods`, `weightedObjective`, `trainerObjective`, `taskLossWeights`,
`nextTaskLossWeights`, `lr`, `lrBase`, `lrSchedule`, `lrStep`,
`hardExampleFeedbackRows`, `methods.trainerObjective`.

## Code path

- `tools/fusion_training_methods.mjs` composes the existing helpers:
  `computeSampleWeights`, `nextLearningRate`, `nextTaskLossWeights`,
  `trainingMethodSummary`.
- `tools/fusion_cycle.mjs` assigns `sampleWeight` to train rows, writes
  `loss-weights.json`, passes `--eval-weight --wdl-weight --amp --errors-out`
  to the trainer, updates stored `lastAbsError` feedback after each cycle and
  keeps raw/unweighted validation MSE/WDL for honest comparison.
- `tools/fusion_torch_train.py` (schema `fusion-train-metrics-v2`) uses the
  weighted sum objective (same gradient scale as the legacy trainer when
  weights are uniform), reports mean MSE/WDL separately, precomputes sparse
  indices, supports optional `--amp bf16`, and emits per-row error keys.
- `tools/fusion_worker.mjs` surfaces the method configuration and per-task
  metrics in `fusion-status.json`.

## Controlled measurements (same machine, 2026-12-21)

All runs used RTX 5060 Laptop, CUDA Torch 2.11.0+cu128, `net89perm.bin`, 4-game
20 ms/60-ply validation unless stated. Candidates were still **rejected** by the
statistical engine gate; there is no strength claim.

1. **First cycle (64 train rows, no validation yet)**: step epoch0, LR 0.001,
   all weights 1.0 (no previous errors; opening/middlegame only so focus does
   not alter them), train MSE 0.213893, WDL 0.742082, combined objective
   0.288101 (report also keeps raw MSE).
2. **Second cycle after adding 145 val rows + 90 train rows** (epoch1):
   154 train /145 val; LR still 0.001 at warmup; 64 rows with prior errors, 31
   hard rows, weights 0.511–1.826; train MSE 0.144700, WDL 0.719612, val MSE
   0.065510, val WDL 0.701538. Adaptive weights wrote next {eval 0.98585,
   wdl 0.11415}. `cand-0002` rejected (degenerate 4 draws in that run).
3. **Third cycle** (epoch2, cumulative 314 train rows): consumed adaptive
   weights 0.98585/0.11415; LR 0.0009997986 (cosine step2); train MSE 0.133477,
   WDL 0.758265, val MSE 0.058432, val WDL 0.700791, combined val 0.137601;
   next task weights {eval 0.96996, wdl 0.13004}. `cand-0003` rejected.
4. **Acceleration microbenchmark**, 1,056 rows (the 88 labelled rows repeated
   ×12 to isolate trainer throughput; not a data-quality experiment):
   - Old eager rebuild: 1 epoch loss 0.18886381, trainSec 0.8831, total 2.934 s, 1,195.8 rows/s.
   - Precomputed sparse indices: loss 0.18886380, trainSec 0.4693, total 2.125 s, 2,250.2 rows/s.
   - Same mean loss within ~1e-8 absolute; full cycle end-to-end still includes
     label/torch-startup/reload/validation overhead (so the total speedup is
     smaller than the trainer-step speedup).
   - bf16 autocast on 1,056: trainSec 0.4142, loss 0.189282; small loss drift
     and slower on the 88-row real batch, so default stays fp32.
5. **Worker integration smoke** with defaults + 2 lanes/4-game val: 4 games,
   376 positions, 1 GPU cycle (`cand-0001` rejected), Deuterium/Xenon completed
   concurrently, trainer schema v2 reported train MSE 0.38872, WDL 0.75314,
   weights range 0.891–1.236 (123 rows), amp off, precomputed indices true.

## Controls and limitations

- Disable/tune: `--wdl-weight 0` (off), `--lr-schedule fixed` or
  `--lr-total-steps`, `--curriculum-focus '{"endgame":1.5}'`,
  `--curriculum-floor`, `--priority-alpha --priority-beta --priority-uniform-fraction`,
  `--amp bf16|off`.
- Weighted training loss is not directly comparable to older pure-MSE numbers;
  raw `trainMse`, `trainWdl`, `valMse`, `valWdl` are always reported separately.
- Prioritized weights currently weight all train rows; no row dropping and no
  stochastic mini-batch replay yet. Adaptive task weights respond to raw
  validation MSE vs BCE scales (bounded by min/max); evaluate stability over
  longer runs before longer schedules.
- No new Elo/strength, promotion, or sample-efficiency claim has been measured
  yet. The next controlled experiment is more engine-validation games and a
  fixed-corpus comparison of baseline vs methods-on candidate quality.
- Not integrated: full PPO/DPO/GRPO/preference methods, PBT, league, MoE/LoRA,
  EWC, multi-teacher distillation training, best-of-N, verifier-guided training,
  full async GPU pipeline. Those remain register items, not claimed features.
