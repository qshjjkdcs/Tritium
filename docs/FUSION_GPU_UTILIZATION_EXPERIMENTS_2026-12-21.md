# Fusion GPU utilization experiments — 2026-12-21

Owner target: constantly utilize up to 95% of the GPU to maximise training.

## Observations (RTX 5060 Laptop, nvidia-smi utilization.gpu, 250 ms sampling)

| Training work | Duration / samples | GPU avg | GPU max | nonzero samples |
|---|---|---|---|---|
| Worker cycle default 12 epochs (1535 rows) | ~1.9 s train; session sampling | 0.2–0.6% | 16–22% | few |
| Direct trainer 300 epochs | ~8.5 s, 34 samples | 30.35% | 57% | 22/34 |
| Direct trainer 1000 epochs | ~20.5 s, 82 samples | 41.17% | 58% | 71/82 |

Direct trainer command: `python tools/fusion_torch_train.py --data fusion-runs/gpu-cycle/train.jsonl --net fusion-runs/nnue/active.bin --epochs 300|1000 --device cuda --out <temp>`.
Outputs were CUDA (`backend: cuda`, deviceName RTX 5060 Laptop GPU), metrics trainLoss ~0.0987 at 300 epochs.

## Finding

- More epochs DOES increase GPU duty cycle: sustained training duration goes from ~1.9s to 8.5s to 20.5s, and average utilization from <1% to 30% to 41%; max observed ~58%.
- The kernel itself appears to top out around ~58% on this tiny full-batch NNUE MLP (two small layers, 1535 rows), even with 1000 epochs. **95% utilization is not reachable with the current model/workload** — measured limit, not a telemetry artifact.
- Next options if genuinely maximizing GPU use: increase model capacity / number of concurrent GPU jobs (but that must be justified against learning per FLOP; the owner also demands minimum redundant computation); or accept ~41% avg by using much longer GPU cycles and validate whether quality improves (gate may reject overfit).

No default change was made: increasing default epochs 12 -> 1000 needs a validation-quality check first (the gate would reject if worse). Honest conclusion: sustained GPU usage is ~41% avg at 1000 epochs, max kernel utilization ~58%, not 95%.

## Follow-up on 22 December

[Two external Fusion UI measurements](FUSION_UI_UTILIZATION_2026-12-22.md)
cover startup, labelling, training, reload and 32-game validation. CUDA graph
replay exceeded the older 58% peak in bursts. Sustained 95% across the full
cycle remains unverified and far above measured averages.
