# Platform compatibility and distribution (owner requirement, 2026-12-20)

**Requirement (added to the goal at 08:10 NZDT):** after project completion the engine
must be at least fully compatible with at least all platforms that Stockfish is
compatible with, and the engine itself must be ready to download as an exe file.

## Stockfish platform coverage (target)

Official Stockfish binaries are distributed for **Windows, macOS (Intel + Apple
Silicon), Linux, Android, iOS**; a web build exists via stockfish.js / stockfish.wasm.
Source builds work anywhere a C++17 toolchain exists.

## Current Tritium coverage

| Platform | Status | Evidence / gap |
|---|---|---|
| Windows x86-64 | **Supported** | MinGW-w64 GCC 16.2 UCRT build (`build=avx2`), full local test suites run on Windows. |
| Linux x86-64 | **Supported** | CI `build-and-test` on ubuntu-latest builds `nopgo build=avx2` and runs all gates. |
| macOS (Intel/ARM) | Not built/tested | No macOS job; needs clang/libc++ build + CI runner (`macos-latest`). |
| Android | Not built | Needs cross-compile (NDK) + UCI adapter / GUI wrapper. |
| iOS | Not built | Needs Xcode target or app wrapper (App Store policy). |
| Web / WASM | Not built | Needs Emscripten/WASM build or port; Stockfish offers stockfish.js. |
| Downloadable exe | **Not yet** | No release artifact yet — need versioned GitHub Release asset (Windows .exe), SHA-256 checksum, README "how to run". |

## Plan (after M1–M23 delivery)

1. **macOS**: add `macos-latest` CI job with clang; verify build + core gate.
2. **Android**: cross-compile with NDK (arm64-v8a), package as a UCI engine library for a
   thin app wrapper.
3. **iOS**: Xcode build target + app wrapper; TestFlight.
4. **Web/WASM**: Emscripten build or stockfish.js-style wrapper.
5. **Exe download**: GitHub Release for Windows with `Tritium.exe`, SHA-256, version tag,
   and a short how-to-run / UCI instructions.
6. Document per-platform build commands and known limits in this file.

Nothing in this file is claimed as done except the Windows and Linux rows.

## GUI launch from the exe (2026-12-20)
Implemented: double-clicking the exe (no args, console stdin) or running `Tritium.exe --gui` starts `gui/server.mjs --engine <exe> --open` and opens the default browser. UCI GUIs spawn with piped stdin and still get the UCI loop. Requires node + gui/ + tools/node_modules beside the exe; no packaged release exists yet (no zip/installer, no GitHub Release). `tests/gui_launch.test.mjs` covers the launcher.
