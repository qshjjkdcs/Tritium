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

Verified earlier: SwiftUI + TritiumCore simulator build, `TritiumEngineTests` (eval 55,
best 1804, nodes 1260), arm64 C ABI qemu smoke. The later `PositionEvalRunnerTests` run
was pending GitHub macOS runner allocation at the last session update.

## Status / not yet done

- Not wired to a live task loop/server; `StaticPositionEvalRunner` is a bounded task
  handler but the UI does not call it yet.
- No BackgroundTasks scheduler, networking, Keychain/signing, or real work queue.
- No physical-device thermal/battery testing, TestFlight, or App Store submission.
- Experimental ML/GPU work not started (opt-in only after validation).

App Store posture: explicit volunteer consent, visible status, immediate pause/stop, no
hidden background compute, no audio/location misuse, no tracking/ads. Background work
will use only official BackgroundTasks APIs; iOS decides whether/when it runs.
