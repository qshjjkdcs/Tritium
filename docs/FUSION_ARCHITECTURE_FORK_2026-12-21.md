# Fusion architecture fork — RTX 40 (Ada) vs Blackwell (RTX 50), owner request 2026-12-21 evening

Owner: "design a fork of fusion that is for rtx 40 series gpus, because the version now is
designed for blackwell gpus, distinguish the counterparts by using blackwell and the other
architectures name on the exes."

## 1. What is actually architecture-specific in Fusion (investigated)

Current GPU path: `tools/fusion_worker.mjs` → `tools/fusion_cycle.mjs` → `tools/fusion_torch_train.py`
(PyTorch CUDA, optional `--vram-fraction` via `torch.cuda.set_per_process_memory_fraction`).
There are **no custom CUDA kernels, no sm_120-only PTX, and no Blackwell-only code** in the repo.
The C++ Fusion exe is a normal x64 binary; it merely starts the worker and reads status.

The only GPU-architecture dependency is the PyTorch/CUDA wheel and the NVIDIA driver:

- Installed here: `torch 2.11.0+cu128`, CUDA 12.8.
- `torch.cuda.get_arch_list()` = `sm_75, sm_80, sm_86, sm_90, sm_100, sm_120`.
  - Blackwell RTX 50 uses sm_120 (compiled).
  - Ada RTX 40 uses sm_89 — not listed explicitly, but CUDA binary compatibility means the
    sm_86 cubin (same major family 8.x) runs on sm_89. So the cu128 wheel is expected to work
    on RTX 40 too, with an appropriate driver. This is an inference, not an RTX-40 test result.
- PyTorch wheel index check (2026-12-21): cu126 has `torch-2.10.0+cu126` cp312 win_amd64;
  cu128 has `torch-2.11.0+cu128` cp312 win_amd64. The cu126 wheel is the more conservative
  Ada choice (CUDA 12.6 supports Ada natively and its driver requirement is older).

Conclusion: the current build is **Blackwell-tested/tuned**, not Blackwell-locked. A separate
Ada fork should differ in recommended GPU dependency + labels, not duplicate the engine core.

## 2. Fork design

Shared Tritium core (one source tree, same `Tritium.exe` build) + two architecture-named
Fusion entry points:

| Edition | Executable | GPU family | Compile arch | Recommended torch |
|---|---|---|---|---|
| Blackwell | `Fusion-Blackwell.exe` | RTX 50 (Blackwell) | sm_120 | torch 2.11.0+cu128 |
| Ada | `Fusion-Ada.exe` | RTX 40 (Ada) | sm_89 | torch 2.10.0+cu126 (or cu128 if driver supports it) |

- The default `Fusion.exe` stays as today's alias (Blackwell-tuned, same file hash).
- Naming uses the architecture name on the exe as the owner asked ("blackwell" and Ada for the other).
  File name is what main.cpp already uses to select the Fusion module (`self.find("fusion")`), so
  both named builds open the same green Fusion home; no C++ fork is needed.
- Shared data: both editions use the same `fusion-runs/` + `fusion-status.json` beside the exe
  (shared champion/models/checkpoints) — training state is not duplicated by edition.
- GPU dependency split: the `FUSION_GPU_SETUP` guidance is edition-specific:
  - Blackwell: `pip install --index-url https://download.pytorch.org/whl/cu128 torch`.
  - Ada: `pip install --index-url https://download.pytorch.org/whl/cu126 torch` (torch 2.10.0).
  The worker uses the Python from `FUSION_PYTHON`; no Python/torch is bundled.
- Telemetry/version labels should say the edition; the shared status schema is unchanged.
- Packaging: include both architecture-named exes in the GitHub release (and keep the generic
  `Fusion.exe` asset). Version suffix is the normal shared release version (e.g. 0.1.65).

## 3. Ada-specific runtime considerations

- RTX 4060/4070/4080/4090 are 8–24 GB; the 8 GB RTX 4060 path is the target. Fusion already
  has `--vram-fraction` (per-process CUDA memory cap) and the 95% GPU budget is reported, not a
  compute limit. Ada users should set `--vram-fraction` if sharing the GPU.
- Keep the CUDA/Torch wheel choice explicit; a Blackwell-tuned cu128 wheel may work on Ada via
  sm_86 compatibility but is not the recommended default there.
- No RTX 40 hardware exists on this machine (only RTX 5060 Laptop, sm_120), so Ada performance
  is NOT measured. Validation here: Blackwell build still works (CUDA cycle ran: backend cuda,
  gpuLoss etc.), file hashes match, UCI conformance unchanged. Real Ada testing is required.

## 4. Acceptance / next steps

1. Design doc (this file).
2. Create architecture-named exes (`Fusion-Blackwell.exe`, `Fusion-Ada.exe`) equal to the shared
   core binary; add to release assets + docs. Optional branch `fusion-ada` for the fork.
3. Optional C++ tweak: show edition in the Fusion window title / About (filename is enough for now).
4. Owner test on an RTX 40 machine: install torch cu126, set FUSION_PYTHON, run Fusion-Ada.exe,
   Start; confirm `backend: cuda` and a GPU cycle completes. Report results honestly.

## Delivery status (v0.1.65 / v0.1.66)

- v0.1.65: `Fusion-Blackwell-0.1.65.exe`, `Fusion-Ada-0.1.65.exe` (same SHA as shared core),
  branch `fusion-ada`, main links bumped.
- v0.1.66: worker status `edition` field (ada/blackwell/generic from exe name), tested with
  Fusion-Ada.exe -> `edition: ada`. Per-architecture setup: docs/FUSION_GPU_SETUP_EDITIONS.md.
- Still required: a real RTX 40 test (install torch cu126 per the guide, run Fusion-Ada.exe).