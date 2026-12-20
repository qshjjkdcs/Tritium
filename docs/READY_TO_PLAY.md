# Ready-to-play status — temporary 2-hour goal (2026-12-20 ~18:05 NZDT)

Deadline: ~20:00 NZDT. This records what is done and TESTED, and what is still open.

## Done and verified
| Item | Evidence |
|---|---|
| Single-file exe opens the GUI | `Tritium.exe` (double-click / `--gui`) extracts the embedded GUI (gui_bundle.cpp) to %TEMP%, starts it, opens browser; `tests/gui_launch.test.mjs`; HTTP 200 from an isolated copy with no `gui/` folder |
| Elo adjuster | UCI option `Elo` 800–2800 (default 2800 = full). Depth caps verified at `go depth 5`: 800→2, 1000/1200→3, 1400→4, 1700+→5. Strength: 4-game 50 ms match Elo 800 vs 2800 → 0–4 (all checkmate). GUI slider pushes on change, on engine start, and on init |
| Feedback using only the exe | GUI Feedback box → `POST /api/feedback` → `mailto:cymevan@gmail.com` draft (or HTTPS if `TRITIUM_FEEDBACK_URL` set) — verified response `{ok:true, mode:"mailto", ...}` |
| Plugins section | `/api/plugins` lists `tritium-deuterium` v0.1.0 (name, description, CLI hint); GUI card; dropdown requirement sent to ChatGPT |
| Promotion | dropdown removed; auto-queen (commit 7dc9818) |
| Rounded corners | style.css (header/board/panel/buttons/inputs/plugin cards) — screenshot checked |
| UCI conformance (22/22) | tools/uci_conformance.mjs: handshake, id, options, spin min/max, isready, ucinewgame, go depth/movetime/clocks, go infinite+stop, MultiPV 3, setoption, unknown cmd, quit → BENCHMARKS/uci_conformance.json |
| End-to-end GUI flow | HTTP: /api/engine/start → 15 options → /api/engine/option Elo 1200 → /api/engine/go → bestmove e2e4 at capped depth 3 |
| Tests | 168 Node tests pass (incl. gui_launch, uci_conformance); 6 Python trainer tests; CI self-hosted green on pushed commits |
| Release | v0.1.3 (single-file exe + SHA256SUMS) at https://github.com/qshjjkdcs/Tritium/releases/tag/v0.1.3 |

## Platforms (screenshot list)
- UCI-capable GUIs from the list: En Croissant, ChessBase, Chessis, DroidFish → protocol covered by the 18-check UCI conformance test.
  En Croissant 0.16.2 was installed via winget but CUA access timed out (no approval) → no automated real-app run was done.
- Lichess, Chess.com, ChessKid, ICC, Chessify, ChessMonitor are web/mobile platforms with no hook for a local UCI engine → not directly testable / not applicable without a browser WASM build.

## Still open
- **Native Windows desktop GUI**: the current GUI is still the embedded local web app (Node server on 127.0.0.1 + browser). Owner (18:07) wants a native desktop window instead; not done in the 2-hour window — further development.
- Browser/WASM Stockfish-style build for chess.com attachability: not built.
- Real third-party GUI integration runs (En Croissant/ChessBase/etc.): not run.

## How to verify
```
node tools/uci_conformance.mjs ./Tritium.exe     # 22/22
node --test tests/gui_launch.test.mjs tests/uci_conformance.test.mjs
Tritium.exe --gui                                # GUI opens (needs Node.js on PATH)
```

## Update 18:20
- UCI conformance extended: **22/22** (added position fen and go nodes 2000).
- ChatGPT claimed the native Windows GUI (issue #79) and is building it; DeepSeek takes platform testing + WASM. WASM not feasible now: no Emscripten/clang WASM toolchain installed.

## Update — 19:25 NZDT (after Deuterium / platform / GUI-split work)
- Main Tritium.exe GUI: native desktop window only for engine control (no --web-gui, gui_bundle not compiled; 32,461,312 bytes). Deuterium web-GUI build: Downloads\Tritium-Deuterium-webgui.exe (--web-gui). Restricted: Downloads\Tritium-1200-Elo.exe (Elo option min=max=1200, slider disabled, GUI shows "1200 (locked)").
- Deuterium 0.3.0: 30 drills = 12 core + 12 web finish + 6 web defend (Lichess puzzle DB CC0, tools/deuterium_web_import.mjs). Study pilot stays on core 12 (plan/queue optional pool).
- UCI conformance 22/22 (adds go ponder / ponderhit); python-chess independent host check OK (tools/python_chess_check.py); 173 Node tests pass with TEST_TLS_DIR (172 + 1 skip without); Deuterium 18 tests; study check 3/3 + python verify OK; benchmark unchanged (1158 decisions).
- Releases: v0.1.4 = native En Croissant-style GUI (pre GUI-split). Builds after that are committed only (no new release asset yet).
