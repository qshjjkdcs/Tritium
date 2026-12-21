# Fusion safety / "not a miner" audit — 2026-12-21 (v0.1.66 editions)

Owner asked: make sure **Fusion-Blackwell** and **Fusion-Ada** are not cryptominers in disguise,
safe to use, and have a near-foolproof failsafe so they don't break the system.

## 1. Binary provenance — the architecture exes are the same verified core

SHA-256 (all identical, v0.1.66):
`16521246179DF27C0386E6B5A9556D3E5765AC7FA04EFAC15A028CE18984454A`
for `Fusion-Blackwell-0.1.66.exe`, `Fusion-Ada-0.1.66.exe`, `Fusion-0.1.66.exe`,
`Tritium-0.1.66.exe` (and Deuterium/Xenon). They are byte-for-byte the same binary built from this
source tree; the exe name only chooses the Fusion entry point (main.cpp `self.find("fusion")`).

## 2. Miner indicators — none found

Byte scan of both architecture exes for lowercase keywords
`stratum, xmrig, monero, randomx, cryptonight, ethash, kawpow, nicehash, nanopool, ethermine,
mining, miner, wallet, bitcoin, lolminer, nbminer, t-rex, pool., stratum+tcp, --donate`
→ **0 hits in each file**.

Source scan of the Fusion pipeline (`tools/fusion_worker.mjs`, `fusion_cycle.mjs`,
`fusion_torch_train.py`, `fusion_training_methods.mjs`, `fusion_validate.mjs`, `fusion_registry.mjs`)
for `http(s)://`, `fetch(`, WebSocket, node:net/tls/http, dgram, urllib, requests
→ **no matches**. Fusion performs no network requests. (PyTorch and the Tritium engine are separate
installed binaries; the worker never downloads anything.)
C++ Fusion paths (`src/deuterium_gui.cpp`, `native_gui.cpp`, `main.cpp`, `en_croissant_link.h`)
contain no WinInet/WinHttp/winsock/curl/socket calls.

## 3. What Fusion actually spawns

`fusion_worker.mjs` spawns only: itself (Node child lanes), `tools/fusion_jobcap.exe` (CPU cap
wrapper), `nvidia-smi` (read-only utilisation probe, 1.5 s timeout), and via `fusion_cycle.mjs`
the Tritium engine UCI (label/validation) and the Python trainer (`fusion_torch_train.py` with
the torch installed under `FUSION_PYTHON`). `fusion_cycle` spawns `fusion_label_search.mjs`,
`fusion_verify_candidate.py`, `fusion_validate.mjs`. No miner/pool processes.

## 4. Failsafes in place

- **CPU hard cap**: Windows Job Object via `tools/fusion_jobcap.exe` — `JOB_OBJECT_CPU_RATE_CONTROL`
  (percent, e.g. 95) plus `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` so all descendants die with it.
  Measured: 12-lane worker CPU avg 48.6% max 75.4%; 1-lane avg 25.5%.
- **Fail closed (new)**: if `fusion_jobcap.exe` is missing the worker now **refuses to run**
  (exit 3, status `error`) instead of continuing uncapped. Explicit `--jobcap 0` overrides for
  manual tests only.
- **Time limit**: worker computes `end = start + minutes*60000` and stops itself; the Fusion UI
  auto-stops and kills the worker at the configured minutes; Start/Pause/Stop are implemented.
- **Stop**: UI terminates the worker process (and the job object kills its children).
- **Watchdog / errors**: worker writes `state: error` + message to fusion-status.json on exceptions
  (`error` handler), UI reads it; crashed runs leave status showing the error.
- **VRAM**: `fusion_torch_train.py --vram-fraction f` calls
  `torch.cuda.set_per_process_memory_fraction` (per-process CUDA allocator cap; opt-in; metrics
  record vramFraction/vramLimitEnforced).
- **GPU compute % is reported, not enforced** (`gpuBudgetEnforced: false`); do not claim otherwise.
- Fusion never edits system settings, never uses admin/overclock, and all data stays in the app
  folder (`fusion-runs/`, `fusion-status.json`).

## 5. Limits of this audit (honest)

- This is a source + binary string review by the same project, not an independent third-party
  security audit. The executable is unsigned (Windows SmartScreen may warn).
- The PyTorch wheel is an external dependency installed from download.pytorch.org by the owner
  following FUSION_GPU_SETUP; it is not bundled or verified here.
- A near-foolproof guarantee is impossible; the above are the concrete controls and evidence.
- Real RTX 40 validation still pending (no Ada hardware here).
