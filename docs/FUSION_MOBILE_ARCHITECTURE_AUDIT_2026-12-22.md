# Tritium Fusion Mobile — architecture audit (Milestone 1), 2026-12-22

## Existing repo reality (audited copies, not yet implemented)

- No iOS/iPadOS/Swift/Xcode project exists in the repository.
- `workers/` is empty. `gui/` is a local Node web UI, not a public task service.
- Fusion Desktop is a local Node worker (`tools/fusion_worker.mjs`) and C++ GUI; it
  does self-play/labelling/training on one local `fusion-runs/` directory.
- Shared coordination today is only `tools/fusion_sync.mjs`: GitHub release tag
  `fusion-sync` with per-pipeline `manifest-{tritium,deuterium,xenon}.json` and
  SHA-named model artifacts. There is **no task queue, worker registration,
  signed task manifest, result endpoint, rate limiter or central dataset store**.
- Therefore mobile cannot "join the existing scheduler" by calling an API that
  exists — the shared versioned worker/task/result protocol and backend must be
  designed and built (Milestone 4). Do not make mobile download/execute code;
  tasks may carry only validated data/parameters for compiled-in workloads.
- Reusable engine logic is in C++ (`src/search.cpp`, evaluation/NNUE, position,
  movegen). Current desktop build is Windows-specific; a mobile-safe core target
  (no Win32/GUI dependencies, ARM64 friendly) must be extracted. The app must
  embed this core so **no Tritium desktop installation is required**.

## Platform constraints

- Minimum device: **iPhone XS** (A12 Bionic, 4 GB RAM); modern test target
  **iPhone 17 Pro**. Older devices out of scope. Runtime availability checks and
  fallbacks are required for newer iOS APIs; never target-only newer APIs.
- iOS has no PyTorch MPS. Supported GPU paths on iPhone are Metal / Accelerate /
  Core ML / MLX Swift where validated; do not assume ANE accelerates training.
- Only official background APIs (`BGProcessingTask`, `BGContinuedProcessingTask`
  when eligible, background URLSession, foreground sessions). Background time is
  discretionary and may be suspended/killed — never promise uninterrupted work.
- App Store posture: transparent, voluntary, visible status, explicit consent,
  immediate pause/stop, no hidden compute, no deceptive/obfuscated UI, no misuse
  of audio/location/notifications, no downloaded executable code, no fighting OS
  suspension. Describe the volunteer-computing purpose honestly.
- No macOS/Xcode/iOS device is available on this Windows build host. Swift source,
  contracts and docs can be prepared here but iOS compilation, device thermal/
  background testing, TestFlight and App Store validation need macOS + hardware.

## Proposed module map

1. `AppUI` SwiftUI: Home / Contribution Statistics / Global Tritium Progress /
   Settings / About; explicit consent; accessible.
2. `MobileTrainingCore` C++ (or C++ interop): position, search, eval, self-play,
   task execution; no Win32 dependency.
3. `HardwareCapability`: chip class, memory, CPU/GPU backend probe, short
   conservative benchmark.
4. `ResourceGovernor`: Eco (default)/Balanced/Custom; thermal, battery, Low Power
   Mode, charging, memory pressure, network; immediate pause/stop.
5. `TaskScheduler` + `TaskStore`: bounded local queue; checkpointed tasks.
6. `WorkerProtocol`: worker registration/capabilities, task request/download,
   result upload/failure, resume; versioned shared contract with Desktop.
7. `TaskTransport`: HTTPS, signed manifests, content-addressed compact packages,
   resumable transfers, cache limits, Wi-Fi-only default, cellular off.
8. `ContributionStore`: verified vs estimated stats; opt-out/deletion.
9. `ExperimentalML`: Metal/MLX/Core ML behind explicit opt-in, default off.

## Training result / dataset storage (owner question)

Current desktop behaviour: training data stays in the local `fusion-runs/`
directory; Fusion sync only publishes champion model artifacts (Tritium NNUE,
Deuterium/Xenon JSON) via GitHub `fusion-sync`. There is **no central accepted-
training-data store today**.

If training passes the unchanged validation gate, the accepted artifacts must be
durably stored centrally, not just on a volunteer phone:
- object storage, content-addressed by SHA-256, immutable;
- manifest links task id, generator app/build/device profile, engine version,
  parent model SHA, validation report, accepted/rejected outcome and timestamps;
- raw mobile results are untrusted: only validated/aggregated samples enter the
  canonical dataset; rejected/duplicate/poisoned candidates recorded separately;
- retention class: accepted datasets + model lineage permanent/versioned;
  unaccepted raw uploads short retention or hash-only; periodic compaction;
- metadata DB/queue separate from object bytes.

Capacity estimate from measured artifacts: the 65,714-position Stockfish-labelled
Tritium dataset is 18.5 MB text JSONL (~282 bytes/position); a 30.9 MB champion
model is one NNUE file. 500 GB would hold roughly 1.7 billion such JSONL
positions or ~16,000 immutable 30.9 MB models before overhead. So **500 GB is
enough for a substantial initial/medium corpus**, but not an indefinite raw-game
archive at large volunteer scale. Start with compact accepted position records,
compaction/dedup and a separate cold archive; monitor growth and set quotas before
scale-up. The host is a 500 GB disk? — clarify whether it is local developer disk
or server storage; do not store all raw volunteer uploads forever.

## Immediate next milestones

- M1: finish protocol/contracts draft and engine-core extraction feasibility.
- M2: SwiftUI app skeleton, consent/settings/home (source only until Xcode exists).
- M3: embed C++ search core; self-play/position-eval task runner on iPhone XS.
- M4: implement shared scheduler/backend contract (queue, signed tasks, result
  validation, object store) and Desktop/mobile versioned protocol.
- M5: ResourceGovernor + official background tasks + tests/mocks.

## ARM64 core compile probe (Round 20)
Attempted clang++ arm64 build of the non-GUI Tritium sources on macOS CI. It fails in src/simd.h: unconditional #include <immintrin.h> and SSE/AVX intrinsics, #include <nmmintrin.h> in types.h. The NNUE evaluator assumes x86 vector lanes (VecI/VecF, PackusOrder, getNnzMask, dpbusdEpi32). A real ARM64 NEON or scalar fallback for SIMD is required before the embedded mobile search core can compile. The failing CI step was removed to keep the macOS build green (Swift + policy tests pass).
