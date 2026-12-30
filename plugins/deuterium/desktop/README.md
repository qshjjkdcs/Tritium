# Deuterium desktop companion — overlay and authorised capture

This is the Windows native companion under Deuterium. It currently provides a
transparent, always-on-top placeholder/custom-asset overlay and explicit,
local-only capture of a user-selected screen rectangle.

**Current scope:** this native helper handles presentation and capture only.
The separate local Node pipeline (`../recognition.mjs` and
`../reconstruction.mjs` plus `../capture-review.mjs`) can recognize a completed
capture, reconstruct a legal game and run a completion-gated review through
`companion recognize`, `companion reconstruct` and `companion review`.
Completion is verified only by an automatic terminal board (checkmate,
stalemate or insufficient material). The review command independently verifies
that gate before connecting local Tritium and records engine/pipeline
provenance. The review page now provides complete-game playback, move history
with classification tags and critical-position navigation; evaluation graphs,
accuracy estimates, opening identification, complete variation exploration and
a full Game Review interface are not yet implemented.
Recognition/reconstruction never run inside the native overlay or while capture
is recording. Capture records are labelled `analysis: "not-run"` and are never
sent to an engine automatically.

## Build

Sources: `overlay.cpp` (window, selector, controls) and `capture.cpp` (session
storage, deduplication and manifests). Use a Windows MinGW-w64 `g++` with the
GDI+ import library (the WinLibs toolchain used for this project qualifies):

```powershell
powershell -ExecutionPolicy Bypass -File .\build.ps1
```

The script writes `deuterium-overlay.exe` beside the sources by default. Pass a
compiler or output path explicitly when needed:

```powershell
.\build.ps1 -Compiler 'C:\path\to\mingw64\bin\g++.exe' -Output .\deuterium-overlay.exe
```

## Use

Settings are stored in `~/.deuterium/v1/companion.json` and the companion is off
by default.

```powershell
node cli.mjs companion enable [--asset PATH] [--monitor N] [--x N --y N] [--opacity 0.2..1.0] [--scale 0.1..4.0] [--capture-interval-ms 250..10000]
node cli.mjs companion select-region
node cli.mjs companion run
node cli.mjs companion captures
node cli.mjs companion recognize SESSION_ID [--orientation auto|w|b]
node cli.mjs companion reconstruct SESSION_ID [--pgn NEW.pgn]
node cli.mjs companion review SESSION_ID --engine PATH --side w|b [--depth 6] [--full] [--html NEW.html] [--profile ALIAS --consent]
node cli.mjs companion delete-capture ID --confirm
node cli.mjs companion clear-region
node cli.mjs companion disable
```

1. Enable the companion with explicit settings. Enabling never starts
   recording and never auto-starts at login.
2. Run `companion select-region`. A dimmed selector covers the current virtual
   desktop. Drag around the chessboard area; Esc or right-click cancels. The
   selected physical-pixel rectangle is saved only after a successful drag.
   If the overlay was already open, restart it so it receives the new rectangle.
3. Run `companion run`. The companion is always-on-top and has no taskbar
   button. It displays owner-supplied art through `--asset`, or a neutral
   runtime placeholder while owner art is pending.
4. **Left-click** the visible companion to start capture. A red **REC
   mm:ss** badge is drawn on the overlay and its window title includes
   `recording`. **Left-click again** to stop immediately. The right-click menu
   also offers **Start capture** when idle, **Stop capture** while recording,
   **Exit overlay**, and **Open captures folder** when not recording. Close/
   Alt+F4 and session shutdown also finalize an active recording.
5. Left-drag moves the overlay when not clicking. While recording, a move that
   would intersect the capture rectangle is refused. Starting capture is also
   refused if the overlay currently overlaps the rectangle. This keeps the
   companion (and its REC badge) out of its own capture.
6. Use `companion captures` to list local sessions and
   `companion delete-capture ID --confirm` to remove one. Without `--confirm`
   deletion is refused.
7. After stopping, run `companion recognize SESSION_ID`. The first saved frame
   must show the standard starting position; the recognizer learns the theme
   from that frame and writes `derived/recognition-deuterium-recognizer-v1.json`
   inside the session. It emits piece placement only and marks frames with
   uncertain squares separately. See the
   [recognition slice record](../../../docs/DEUTERIUM_RECOGNITION_2026-12-30.md)
   for scope and limits.
8. Run `companion reconstruct SESSION_ID` to consume the cached recognition
   result. Every saved frame must be recognized, and each distinct consecutive
   placement must be reachable by exactly one legal move. The command writes
   versioned reconstruction JSON and a PGN under `derived/`. `--pgn NEW.pgn`
   copies the PGN without overwriting an existing file. A completed game is
   review-eligible only when the final board is checkmate, stalemate or an
   insufficient-material dead position; other sequences produce a `*` PGN and
   stay review-locked. Resignation, timeout/flag, agreed draws and claimable
   draws are not inferred. See the
   [reconstruction slice record](../../../docs/DEUTERIUM_RECONSTRUCTION_2026-12-30.md).
9. For a review-eligible game, run `companion review SESSION_ID --engine PATH
   --side w|b` to run the existing Tritium coach through the shared analysis
   cache. The completion gate is checked before the engine connects; a tampered
   or unverified claim is refused. The command writes versioned review JSON and
   HTML under `derived/` with engine identity, requested depth/side, analysis
   contract versions, capture/recognition/reconstruction identities, completion
   proof and PGN hash. `--html NEW.html` copies the page without overwrite.
   `--profile ALIAS --consent` is required together for optional player-profile
   evidence. The self-contained page now opens with complete-game playback,
   clickable move history with analysis tags, critical-position navigation and
   an expandable board while retaining lesson practice. It does not yet provide
   evaluation graphs, accuracy estimates, opening identification or complete
   variation exploration. See the
   [review slice record](../../../docs/DEUTERIUM_REVIEW_2026-12-30.md).

Capture sampling pauses while the right-click menu is open so the menu cannot
appear in frames. Opening the captures folder is hidden while recording;
stop first if you need it.

Without a selected region, Start capture is disabled in the menu and a click
explains how to select one. Capture settings apply when the overlay process
starts; changing the asset, interval, rectangle or position requires restarting
that process.

`--asset` accepts a PNG/JPEG/BMP image that GDI+ can decode. `--monitor` is a
1-based display index ordered by virtual-screen position. If `--x`/`--y` are
omitted, placement uses that monitor's work area; explicit coordinates take
precedence and are clamped to the virtual desktop. Transparent pixels pass
mouse input through to applications beneath them.

## Capture data and cost

Capture storage is `~/.deuterium/v1/companion-captures/<session-id>/`:

- `session.json` — `deuterium-capture-session-v1`, session status
  (`recording`, `complete` or `failed`), timestamps, physical-pixel rectangle,
  interval, changed-frame count, sample count, source and
  `analysis: "not-run"`.
- `frames.jsonl` — one line per sample, including samples whose pixels were
  unchanged. Unchanged samples have `"file": null`; this preserves evidence that
  capture was still active without writing duplicate PNGs.
- `frame-NNNNNN.png` — one PNG for each sample whose 32-bit pixel data differed
  from the immediately preceding sample.
- `derived/recognition-deuterium-recognizer-v1.json` — optional local
  placement recognition evidence.
- `derived/reconstruction-deuterium-reconstructor-v1.json` and `.pgn` — optional
  legal reconstruction, completion evidence and PGN. A reconstruction with
  unverified completion uses result `*`.
- `derived/review-deuterium-capture-reviewer-v1-<reviewId>.json` and `.html` —
  completion-gated review analysis, engine provenance and self-contained
  full-game review page.

The default interval is 1,000 ms and can be configured from 250 to 10,000 ms.
Regions must be 32×32 to 16,384×16,384 pixels and at most 32,000,000 pixels.
Only samples at the configured interval are kept; this is not video. Keeping
the rectangle on the board and leaving notifications/clocks out of it reduces
capture noise and private content. Capture is a GDI desktop copy, so anything
another window places over the rectangle is included.

`session.json`, frame logs and PNGs are ordinary per-user files. They are not
encrypted. Storage is bounded by your chosen rectangle, interval and recording
duration; there is no artificial daily limit and no automatic retention policy.
Delete sessions you no longer need. A recording that crashes or is killed
leaves a `recording` manifest that `companion captures` shows as incomplete;
its PNGs are still present. A failed finalization is shown in the overlay.

Capture itself performs no analysis and no frame is uploaded or used to update
the player profile. Recognition and reconstruction are separate, explicitly
invoked, local post-capture operations that refuse an active `recording`
manifest. Reconstruction requires every saved frame to be recognized and a
unique legal move between distinct placements. Review gating is explicit:
`reviewEligible` is true only for verified automatic-terminal games, and
unverified reconstructions use PGN result `*`, which the existing review parser
rejects. `companion review` is the explicit, completion-gated exception that
launches local Tritium analysis through the shared cache; it refuses a locked
game before connecting the engine. Nothing is uploaded and no engine review is
run automatically. Raw capture export is not implemented yet. Reconstructed
PGNs can be copied with `companion reconstruct --pgn`; review pages with
`companion review --html`.

## Privacy and fair play

- Capture requires a running, explicitly enabled companion and a left-click or
  menu action for every session. It never records automatically at launch.
- Recording state is visible through the REC badge, the window title and the
  right-click Stop control. Clicking the companion stops it immediately.
- The companion refuses to overlap the selected region while recording, so it
  cannot contaminate frames with an opaque asset or its recording indicator.
- Data is local and per-user. Capture, recognition and reconstruction use no
  engine analysis or network. The explicit completion-gated review command
  launches only the local Tritium executable the user specifies; its analysis
  cache, reports and HTML stay local. No external service, language-model API,
  training upload or global model contribution is involved.
- Use the companion only where the platform or event permits screen capture
  and companion software. If recording is prohibited, use a completed-game PGN
  import instead once that path exists. This is a recording tool, not a way to
  bypass anti-cheat or obtain active-game advice.
- The owner retains final creative control. The runtime placeholder is not a
  proposed pet design; no final appearance, colours, personality, animation or
  identity is implemented.

## Validation

From `plugins/deuterium`:

```powershell
node --test test.mjs
```

The suite covers settings schema v1→v2 migration, strict capture-region and
session-manifest validation, launch arguments, a native synthetic capture
self-test (deduplication, PNG signatures, frame log and manifest), session
listing, confirmed deletion, PNG safety, conservative board/piece recognition
on synthetic boards, legal reconstruction/PGN/completion gates,
completion-gated review provenance/cache tests, and the existing Deuterium
tests. There are 50 tests: 47 pass with 3 engine-dependent skips when `TRITIUM`
is unset, and all 50 pass with the worktree's compiled `Tritium.exe` 0.1.89.

Manual/UI validation performed for this slice:

- MinGW-w64 GCC 16.2.0 build: exit 0.
- Native renderer self-test with placeholder and custom PNG: pass.
- Region selector on a DPI-aware 2880×1800 display at 200% scaling using window
  messages: a drag at physical (120,140)→(440,380) wrote
  `{"x":120,"y":140,"width":320,"height":240}`; Escape closed with code 1 and
  wrote no file.
- Real companion window with a synthetic topmost test window at
  (800,400,320,240): left-click toggled the title into/out of `recording`; eight
  samples produced seven changed PNGs; the manifest validated through the Node
  API; WM_CLOSE exited 0.
- Isolated end-to-end CLI flow: enable → select-region → run → click start/stop
  → captures → refused deletion without `--confirm` → confirmed deletion →
  clear-region → disable; all exit codes and data checks passed.
- Final rebuilt binary UI check: a second Deuterium overlay displayed an opaque
  generated 320×240 target at (800,400). Left-click on the capture companion
  entered/left `recording`, six samples produced one intentionally unchanged
  PNG, the captured center pixel was exactly RGB 240,200,60 from that target,
  and the session validated through the Node API.
- Capture-to-recognition integration check: a second Deuterium overlay displayed
  a synthetic 576×576 starting-position board; the companion captured the
  desktop session and the recognizer found the 56 px board at image (64,64),
  mapped it to screen origin (864,464), inferred White at bottom and recovered
  the exact initial placement.
- Reconstruction tests verified checkmate and a known stalemate line, produced
  PGNs accepted by the existing review replay parser, kept an unfinished game
  review-locked with result `*`, refused uncertain/missing/inconsistent
  evidence, and exercised CLI PGN export and overwrite refusal.
- Capture-review tests verified that non-terminal or tampered "verified" claims
  lock before engine use, that review artifacts record engine/pipeline
  provenance and reuse the analysis cache, that different depths preserve
  separate review files, and that the HTML marks verified capture endings and
  embeds the complete-game positions and markers. The engine-gated CLI test
  passed with the worktree's compiled Tritium including consenting profile
  evidence, HTML copy and overwrite protection.
- Full-game page smoke: a generated synthetic Fool's-mate review page loaded
  locally in headless Chrome; it verified four moves, two analysis tags,
  verified-ending metadata, Next/Last/First, both arrow keys, move-list jumps,
  critical-position practice opening at ply 2, expand/collapse, and Play
  autoplay stopping at the final position. The screenshot layout at 1280×1100
  was inspected. This uses synthetic review data rather than a platform capture.
- No real user companion settings or capture directory were created by these
  tests. No Tritium engine or Fusion source was changed and no engine benchmark
  was rerun for this companion-only slice.

Limits of that evidence: the UI checks ran on one DPI-scaled display, not a
multi-monitor rig, and used synthetic content rather than a chess platform.
Capture/selector coordinates are physical pixels and use the virtual desktop,
but multi-monitor arrangements remain to be tested explicitly. The native
self-test validates storage mechanics only; recognition tests use synthetic
boards and are not real-platform accuracy measurements. The review page now
provides complete-game playback, move history and critical-position navigation,
but it does not yet provide evaluation graphs, accuracy estimates, opening
identification, opponent-side classification, full explanation modes or a full
variation-exploration UI.

## Next slices

1. Extend recognition beyond synthetic fixtures and initial-position
   recordings to additional real themes, imported images and mid-game
   calibration, preserving explicit uncertainty.
2. Add verified external completion evidence for resignation/timeout/draw
   events and broaden automatic-draw detection, without guessing from the
   board.
3. Extend the current playback/move-history page into the complete Game Review
   interface on the verified review pipeline: evaluation graphs, accuracy
   estimates, opening identification, richer explanations and interactive
   variation exploration; preserve historical provenance.
4. Add capture import/export and richer in-app controls in the unified
   Deuterium interface. Replace the placeholder with owner-supplied assets when
   provided.
