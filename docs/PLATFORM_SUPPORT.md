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

## UCI compatibility test (2026-12-20)
- tools/uci_conformance.mjs: 22/22 checks pass (uci handshake/id/options, isready, ucinewgame, go depth/movetime/clocks, go infinite+stop, MultiPV 3, setoption Hash/Threads, unknown command, quit).
- The screenshot's list (Lichess, Chess.com, ChessKid, ICC, En Croissant, Chessify, ChessMonitor, ChessBase, Chessis, DroidFish): Lichess/Chess.com/ChessKid/ICC/Chessify/ChessMonitor are web/mobile platforms that do not load a local UCI engine (no plugin hook) -> not directly testable; En Croissant/ChessBase/Chessis/DroidFish are UCI-capable GUIs -> covered by the UCI conformance test; the actual third-party apps were not installed in this environment, so that is protocol-level evidence only.
- Elo adjuster: UCI option Elo 800..2800 (default 2800 = full strength) caps search depth to human-like tiers; GUI slider added.
- Feedback: GUI Feedback box -> /api/feedback -> mailto to cymevan@gmail.com (or HTTPS TRITIUM_FEEDBACK_URL); no extra files needed.

## Elo adjuster evidence (2026-12-20)
- UCI option Elo (spin 800..2800, default 2800 = full strength). Below 2800: human-like tier cap on search depth (<1000 beginner 2; <1300 casual 3; <1600 intermediate 4; <1900 advancedclub 6; <2200 expert 8; else master 12).
- Verified with go depth 5: 800 -> maxDepth 2; 1000/1200 -> 3; 1400 -> 4; 1700+ -> 5 (cap above 5).
- Strength check: 4-game match at 50 ms/move, Elo 800 (both colours) vs Elo 2800: high 4, low 0, draws 0, all checkmate.
- GUI slider: pushed on change, on engine start, and on init if the engine is already running; duplicate Elo field hidden from UCI settings.

## Independent UCI host check (python-chess, 2026-12-20)
- tools/python_chess_check.py (pip install chess) drives Tritium.exe via python-chess SimpleEngine.popen_uci: id parsed, 15 options, analysis e2e4 +24 cp, 6-ply self-play all legal, MultiPV 3 returns 3 lines, Elo option exposed 800/2800/2800. This is a third-party UCI implementation independent of our own adapter - additional evidence for UCI-host compatibility.
