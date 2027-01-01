# Fusion GPU setup — by architecture edition

Fusion v0.1.65 ships two architecture-named exes sharing the same core binary.
Both use PyTorch CUDA for NNUE training through `FUSION_PYTHON`; nothing heavy is bundled.

## Blackwell — RTX 50 series (e.g. RTX 5060 Laptop, sm_120)

Use `Fusion-Blackwell.exe` (or the plain `Fusion.exe` alias).

1. Install Python 3.12 x64.
2. `python -m pip install --index-url https://download.pytorch.org/whl/cu128 torch`
   (this is the wheel tested on the RTX 5060 here: torch 2.11.0+cu128, CUDA 12.8).
3. `python -c "import torch; print(torch.cuda.is_available()); print(torch.cuda.get_device_name(0))"`
4. `setx FUSION_PYTHON "C:\path\to\python.exe"`, then start Fusion-Blackwell.exe → Start.
   Status `backend: cuda`, `edition: blackwell`; GPU cycles are short CUDA bursts.

## Ada — RTX 40 series (e.g. RTX 4060, sm_89)

Use `Fusion-Ada.exe`.

1. Install Python 3.12 x64.
2. Recommended: `python -m pip install --index-url https://download.pytorch.org/whl/cu126 torch`
   (wheel index checked 2026-12-21: torch 2.10.0+cu126 cp312 win_amd64 exists; CUDA 12.6
   natively supports Ada and has an older driver requirement than cu128).
   `torch 2.11.0+cu128` is expected to run too — its sm_86 cubin is binary-compatible with
   sm_89 — but that is an inference; it has not been tested on an RTX 40 here.
3. Check CUDA as above; `setx FUSION_PYTHON ...`, start Fusion-Ada.exe, Start.
   Status should show `backend: cuda`, `edition: ada`.
## CUDA memory budget

The Fusion GPU slider (worker `--gpu`) sets the maximum fraction of visible
device memory the PyTorch CUDA allocator may use for Tritium training. The
worker's optional `--vram-fraction` can lower that ceiling (for example, 0.5 for
50%). At 0%, the worker runs self-play data generation and any enabled auxiliary
training. Explicit `--cpu-train 1` selects the CPU for Tritium training even if a CUDA device is requested.

Worker status records `requestedVramFraction` when a cycle can use CUDA.
`confirmedVramFraction` records the matching cap from the latest completed cycle
and is cleared when a new cycle starts. CPU and other accelerator backends
leave it empty. The cap covers allocations managed by PyTorch's CUDA allocator.
GPU compute, CUDA context memory, external allocations, and other processes
are outside that cap.

## Honest limits

This machine has only an RTX 5060 Laptop (Blackwell sm_120). No RTX 40 GPU was available,
so the Ada edition’s CUDA path is **not measured** here. The shared core and named exes are
verified (identical SHA-256, UCI unchanged). Real RTX 40 testing is required before claiming
Ada performance. Design: docs/FUSION_ARCHITECTURE_FORK_2026-12-21.md.
