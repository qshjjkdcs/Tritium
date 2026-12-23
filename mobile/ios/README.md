# Tritium Fusion Mobile — iOS/iPadOS

Minimum supported device: **iPhone XS** (A12, 4 GB). Modern target: iPhone 17 Pro.
Deployment target: iOS 16.0.

The app is **standalone**: the C++ search/NNUE core is embedded in a `TritiumCore`
static library and exposed to Swift via a C ABI. No Tritium desktop installation is
required. Only compiled-in task handlers run; no downloaded code.

## Targets

- `TritiumFusionMobile` — SwiftUI app (Home, Contribution, Global Progress, Settings, About).
- `TritiumCore` — 28 engine C++ sources + Fathom tablebase + C ABI wrapper
  (`../engine-core/tritium_mobile.cpp`), with ARM64 NEON SIMD support and the NNUE net
  embedded from repo-root `net89perm.bin` using Mach-O `.incbin`.
- `TritiumFusionMobileTests` — iOS Simulator XCTest bundle:
  - `TritiumEngineTests`: engine init, static eval 55, depth-4 best 1804 (e2e4), nodes 1260.
  - `PositionEvalRunnerTests`: bounded static position-eval task, invalid-input rejection,
    cancellation.
  - `AppModelTests`: standalone demo evaluation and settings persistence.
  - `SessionStateTests`: arm/begin/pause/resume/cancel session transitions.
  - `MobileAPIClientTests`: URLProtocol-mocked coordinator register/lease/result contract,
    auth headers, empty lease, validation, and HTTPS enforcement.
  - `MobileTaskPayloadTests`: verified HTTPS payload download, size/SHA-256 checks,
    schema/FEN/limit validation.
  - `MobileTaskSignatureTests`: Node-generated Ed25519 lease fixture, canonical JSON,
    tamper and wrong-key rejection.
  - `MobilePositionEvalExecutorTests` / `MobilePositionEvalTaskRunnerTests`: verified
    lease → payload → engine → result submission, including failure result reporting.
  - `BackgroundTaskControllerTests`: coordinator-backed background unit.

## Local build (Mac with Xcode)

1. Fetch the NNUE net used by the smoke target to the repo root as `net89perm.bin`.
   CI uses the current fusion-sync Tritium asset (`tritium-nnue-b7aba52339040fd6.bin`).
2. Install XcodeGen (`brew install xcodegen`).
3. From `mobile/ios`: `xcodegen generate`.
4. Build simulator (unsigned):
   `xcodebuild -project TritiumFusionMobile.xcodeproj -scheme TritiumFusionMobile -configuration Debug -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build`
5. Pick an available iPhone simulator UDID and run:
   `xcodebuild -project TritiumFusionMobile.xcodeproj -scheme TritiumFusionMobile -configuration Debug -destination 'platform=iOS Simulator,id=<UDID>' CODE_SIGNING_ALLOWED=NO test`

The Simulator build is restricted to arm64 (macOS GitHub runner is arm64) so the NEON
engine branch is compiled. Physical device builds need Apple signing; not configured yet.

## GitHub Actions

`.github/workflows/fusion-mobile-macos.yml` runs on `macos-latest`:
- downloads the current Tritium NNUE net,
- runs XcodeGen,
- builds the SwiftUI app + `TritiumCore` for arm64 iOS Simulator,
- runs the iPhone Simulator XCTests,
- runs the Swift resource-policy tests (standalone `swiftc` harness),
- runs a cross-compiled arm64 core smoke under qemu on an Ubuntu job.

Verified: SwiftUI + TritiumCore arm64 Simulator build; **33 Simulator tests passing**
(engine, position-eval runner, session reducer, coordinator client, verified payload
loader, depth-aware executor/task runner, AppModel network flow, and coordinator-backed
BackgroundTasks path); arm64 C ABI qemu smoke. System thermal/LowPowerMode/battery/network
gating is wired into the simulator-tested AppModel/BackgroundTasks code.

## Status / not yet done

- The standalone demo runs one static evaluation from Start. Optional Settings let the
  user enter an HTTPS coordinator URL and enable network consent; Home then offers
  **Run one coordinator task**, which registers, leases, verifies the payload, evaluates
  and submits the result. No default coordinator/server is configured.
- After compute consent, an official `BGProcessingTask` is scheduled. If network consent
  and a coordinator URL are set, it runs one coordinator lease in the background;
  otherwise it runs the bounded local position-eval demo. iOS controls timing and
  device testing of actual scheduling is still required.
- Worker credentials are stored per-coordinator in Keychain after first unlock and reused;
  a 401 triggers one fresh registration retry.
- Ed25519 task-lease signature verification is implemented and tested against a
  Node-generated fixture; Settings exposes the optional task-signing public key and passes it to both coordinator clients. `MobileAPIClient` accepts an optional pinned public key
  No deployed TLS coordinator, production result ingestion, or physical-device testing yet.
- No physical-device thermal/battery testing, TestFlight, or App Store submission.
- Experimental ML/GPU work not started (opt-in only after validation).

App Store posture: explicit volunteer consent, visible status, immediate pause/stop, no
hidden background compute, no audio/location misuse, no tracking/ads. Background work
will use only official BackgroundTasks APIs; iOS decides whether/when it runs.
