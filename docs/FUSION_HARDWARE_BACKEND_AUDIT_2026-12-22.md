# Fusion hardware-aware training backend — audit 2026-12-22

Owner objective: maximize useful training progress per unit of compute/energy/bandwidth/cost
(not merely utilization); preserve functionality and avoid unnecessary rewrites.

## Current concrete state (develop)

- `tools/fusion_hardware_probe.py` reports OS/arch, Python, torch, CPU count/capability,
  CUDA device properties/memory/compute capability, XPU/MPS availability and usable backends.
  Tested here: Windows AMD64, 24 logical CPU cores, AVX512, Python 3.12.14, torch
  2.11.0+cu128, RTX 5060 Laptop 8150.6 MiB, CC 12.0.
- Measured one-epoch trainer throughput (same objective/data/net): 200 rows CPU
  0.1918 s / 1042.8 rows/s, CUDA 0.3092 s / 646.8 rows/s (tiny batch: CPU competitive);
  16,000 rows CPU 4.8068 s / 3328.6 rows/s, CUDA 0.4976 s / 32156.8 rows/s (~9.7x).
  Auto prefers CUDA when available, but backend ranking must consider actual batch size.
- `tools/fusion_torch_train.py --device {auto,cuda,rocm,xpu,mps,cpu}`:
  auto tries CUDA/ROCm (PyTorch `cuda` API), Intel XPU, Apple MPS, then CPU;
  explicit unavailable device returns error. Device name is reported for each backend.
  Tiny CPU test (`--device cpu`, 128 rows, 1 epoch) and auto CUDA test both passed.
- CUDA-only paths remain CUDA-only and are disabled for other backends: bfloat16 autocast,
  CUDA graphs/streams, CUDA VRAM accounting. CPU-only path is working; it is honest about
  GPU budget 0.
- `Fusion-CPU.exe` edition detection exists in the GUI, passes `--cpu-train 1` and still
  forwards the Python path; packaging includes Fusion-CPU.exe. Not yet in a public release.
- CPU hard cap: rebuilt tools/fusion_jobcap.exe from source (source had stats support the
  checked-in binary lacked). 8 s probes: 95% -> 92.6%, 65% -> 66.3%, 35% -> 35.0%;
  short 15/5 probes ~15.4/5.2%. This is the Windows Job Object hard cap, not a utilization
  target. 4 s 95% sample was 82.2% due startup overhead.
- Scheduled start: worker `--start-at-ms` waits with state=scheduled before any trainer starts;
  GUI forwards an epoch-ms persisted `fusion-schedule.txt`; `tools/fusion_schedule.mjs` writes
  or cancels it. No in-GUI time picker yet; not release-tested.
- Existing worker close/reopen behavior is preserved (named job; closing window does not stop
  the worker/scheduled wait; reopened Fusion adopts PID).

## Not yet built / validated

- **Apple Silicon** native ARM64 build, Metal/MPS throughput benchmark, MLX backend,
  unified-memory/zero-copy optimization and P/E-core scheduling schedule. No Apple hardware
  is available in this session, so no MPS/MLX claim is made.
- AMD ROCm and Intel XPU code paths are routed via PyTorch devices but **not hardware-tested**;
  CUDA-specific features are gated to backend=='cuda'. No oneAPI/custom kernels yet.
- Multi-GPU training (data parallel) not implemented; trainer uses one selected device.
- Hardware-ranked selection by measured training throughput is not implemented; auto uses
  capability order CUDA/ROCm, XPU, MPS, CPU.
- AVX512+VNNI build was measured: same node count, nps median difference ~0.6% within noise
  (2.016/2.185/2.158 vs 2.274/2.171/2.170 M nps); not adopted. No NEON/NUMA/affinity/PGO/LTO
  work beyond existing -flto/PGO targets. Owner spec was truncated at "Efficient transposition".
- Training-strength pipeline remains paused; champion base-b7aba5233904, 0 accepted.

## Recommended next steps

1. Run a hardware capability inventory on each platform (CI/volunteer machines) and store
   the probe JSON with benchmark runs.
2. Measure real tiny-NNUE training throughput on CUDA vs CPU (and MPS/MLX/XPU/ROCm when
   hardware exists) using the same data/objective and report sec/epoch, throughput, memory.
3. Add backend ranking only after measured results; CPU-only builds must choose CPU without
   requiring torch CUDA.
4. Add an in-GUI schedule picker/cancel and validate scheduled worker across closing/reopening
   Fusion and machine sleep. Verify CPU cap in actual worker runs at 65/35 as well as 95.
5. Re-cut release with post-v0.1.85 commits after gates.