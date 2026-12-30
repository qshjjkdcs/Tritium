# Deuterium desktop companion — authorised local capture slice (2026-12-30)

Status at this slice: overlay presentation plus explicit, local-only
screen-region capture and session storage are implemented under Deuterium.
Board/piece recognition, legal-move validation, reconstruction, PGN,
completion verification and review unlocking were **not** implemented yet. No
active-game advice exists.

This is the second slice under the 2026-12-30 Deuterium directive. The first
slice (native overlay, private settings and launcher) is recorded in
`docs/DEUTERIUM_OVERLAY_2026-12-30.md`. Tritium and Tritium Fusion sources were
not modified.

Follow-up: the post-capture recognition slice later landed and is recorded in
`docs/DEUTERIUM_RECOGNITION_2026-12-30.md`. This document remains the record
of capture scope and validation.

## What landed

Under `plugins/deuterium`:

- `desktop/overlay.cpp` now also contains:
  - a topmost, dimmed, DPI-aware full-virtual-desktop region selector
    (`--select-region OUT.json`) with drag selection, live dimensions, Esc/
    right-click/close cancellation and physical-pixel output;
  - left-click start/stop capture, with left-drag movement preserved;
  - a right-click Start/Stop capture menu plus Exit overlay, with Open captures
    folder available when not recording; sampling pauses while this menu is open
    so the popup cannot enter frames;
  - a red `REC mm:ss` overlay badge and a `recording` window title while
    active;
  - an overlap guard that refuses capture if the companion covers the selected
    rectangle and refuses drag moves into it while recording;
  - finalization on stop, close, Windows session end and window destruction.
- `desktop/capture.cpp` / `capture.hpp` implement:
  - region validation (32×32 minimum, 16,384 maximum dimension, 32,000,000
    pixel cap, virtual-screen fit);
  - exclusive timestamp/GUID session directories and atomic JSON writes;
  - GDI desktop sampling into a 32-bit DIB, PNG encoding through GDI+;
  - exact pixel comparison with the previous sample so unchanged frames are
    logged but not saved as duplicate PNGs;
  - `session.json`, append-only `frames.jsonl` and `frame-NNNNNN.png` evidence;
  - complete/failed status and descriptive storage errors. No network, engine,
    recognition or analysis code is linked into this module.
- `companion.mjs`:
  - settings schema `deuterium-companion-settings-v2` adds `captureRect` and
    `captureIntervalMs`; v1 files migrate when read without enabling capture;
  - strict capture-region and session-manifest validation;
  - launch arguments include capture storage, interval and optional rectangle,
    but never auto-start capture;
  - region-selector and region-file helpers;
  - native `--capture-self-test` storage smoke support is also available for
    development and automated tests (synthetic frames, no screen sampling).
- `cli.mjs` adds `companion select-region`, `clear-region`, `captures`,
  `delete-capture ID --confirm` and `enable --capture-interval-ms N`, in
  addition to `enable`/`disable`/`status`/`run`. Existing profile commands are
  unchanged.
- `test.mjs` adds settings migration, malformed-evidence rejection, native
  deduplication/storage, session-list and confirmed-deletion tests.
- `desktop/README.md` and the plugin README document operation, privacy and
  limits. `package.json` already packages `companion.mjs` and the whole
  `desktop` directory.

## Interaction contract

1. `companion enable` is an explicit, persistent opt-in and starts nothing.
2. `companion select-region` launches the dimmed selector. The user drags the
   board rectangle; the selected physical-pixel rectangle is persisted only on
   a successful non-tiny drag. Cancel writes nothing.
3. `companion run` launches the overlay with settings and capture storage. The
   rectangle is applied on launch; a running overlay must be restarted after
   re-selection.
4. A single left-click starts capture; a second stops it. The menu has the same
   Start/Stop action plus Exit; Open captures folder is shown only when not
   recording. Capture sampling pauses while the menu is open so its popup cannot
   enter frames. Capture never starts automatically: it requires that explicit
   click or menu action.
5. Recording is visible. The badge and title are secondary to the overlay's
   main stop affordance (left-click again).
6. If the selected rectangle is missing or outside the current desktop, or if
   the overlay intersects it, capture refuses to start and explains why. While
   recording, dragging the overlay into the rectangle is blocked.
7. Capture output is local and unanalysed. The manifest records
   `analysis: "not-run"` and `source: "local-screen-region"`.

## Output contract

Each capture session owns one directory under
`~/.deuterium/v1/companion-captures/`:

```text
<session-id>/
  session.json       deuterium-capture-session-v1
  frames.jsonl       one JSON line per captured sample
  frame-000001.png   saved only when pixels differ from the previous sample
```

The session ID embeds UTC time and eight GUID-derived hexadecimal characters.
`session.json` records status, UTC start/end, physical-pixel region, interval,
saved-frame count, total sample count, frame-log filename, source, analysis
state and failure text. `frames.jsonl` records every sample; unchanged samples
use `"file": null` and remain evidence that capture was still active. The
manifest is updated atomically at start and stop. A killed process can leave a
`recording` manifest, which consumers must treat as incomplete.

The Node CLI validates these contracts before listing them through
`companion captures`. Deletion requires an exact session ID and `--confirm`;
unconfirmed deletion does not touch files. This is the current privacy control
for capture data. Raw capture export and selective frame retention are not yet
implemented.

## Privacy and fair-play mapping

| Requirement | This slice |
| --- | --- |
| Optional activation | Explicit `companion enable`; disabled by default; no login auto-start; no automatic capture. |
| User-authorised capture | Only a click or capture menu action starts recording; region must be selected separately; visible REC state. |
| Recording termination | Left-click again stops immediately; menu Stop; close/session-end finalizes. |
| Data deletion | `companion captures` then `companion delete-capture ID --confirm`; unconfirmed requests refused. |
| Local-by-default | Native screen copy → local PNG/JSONL only. No network calls, no engine or profile reads/writes during capture. |
| Separation of recording and analysis | Capture module has no recognition/analysis dependency; it never unlocks review. No active-game advice exists. |
| Fair play | No position evaluation, move recommendation, tactical alert or automated moves. Recording is raw evidence for post-game processing only. Operators must respect platform rules. PGN import for cases where recording is prohibited is not implemented in this slice. |
| Competitive Tritium | Overlay/capture is an opt-in Windows companion, not linked into Tritium's search or evaluation build. No engine files changed. |
| Owner art control | Only neutral runtime placeholder or user-supplied asset; no final pet appearance/animation/identity. |

## Validation performed

- **Build:** MinGW-w64 GCC 16.2.0 produced `deuterium-overlay.exe` with exit 0
  and no warnings after the capture changes.
- **Automated:** `node --test test.mjs` from `plugins/deuterium` — **32 tests,
  30 passed, 2 environment skips** (engine-dependent tests). The native suite
  validates the synthetic four-sample capture (two changed PNGs, four logged
  samples), PNG signatures, manifest fields and deduplication.
- **Region selector:** on a physical 2880×1800 display at 200% scaling, a
  window-message drag from (120,140) to (440,380) wrote
  `{"schema":"deuterium-capture-region-v1","x":120,"y":140,"width":320,"height":240}`.
  Escape closed with exit 1 and no output file. The test process was made
  per-monitor DPI-aware so coordinates were physical pixels.
- **Real overlay capture:** a temporary topmost synthetic window occupied
  (800,400,320,240). The overlay was started outside it. Two window-message
  clicks on the overlay toggled the title between normal and
  `Deuterium companion overlay (placeholder) - recording`; eight samples
  produced seven changed frames; the manifest finalized complete; the session
  validated through the Node API; WM_CLOSE returned exit 0.
- **End-to-end CLI:** in an isolated temporary home, `enable` → real
  `select-region` (drag at 820,420→1100,620 saved 820,420,280,200) → `run` →
  overlay click start/stop (seven samples, six changed frames) → `captures`
  listed the complete session → deletion without `--confirm` exited 1 and kept
  files → `delete-capture --confirm` removed the session → `clear-region` and
  `disable` saved their states. All required checks passed.
- **Final rebuilt binary UI check:** a second Deuterium overlay showed an
  opaque generated 320×240 target at (800,400), avoiding any synthetic desktop
  content. Left-click entered/left `recording`; six samples produced one
  intentionally unchanged PNG; the captured center pixel was exactly RGB
  240,200,60 from that target; the manifest validated through the Node API.
- **Isolation:** these UI runs used temporary capture roots and temporary
  homes. No user `companion.json` or capture directory was created; no
  overlay/fixture process remained. No real user game content was captured.
- **Not run:** no Tritium engine or Fusion build/benchmark was rerun because
  no engine or Fusion source changed.

## Honest limits

- The selector and overlay use the Windows virtual desktop and physical
  pixels, including negative multi-monitor coordinates by design, but these
  checks exercised one 2880×1800 display at 200% scaling, not a multi-monitor
  arrangement.
- Automated interaction used posted window messages for clicks/drags with a
  synthetic topmost test window. This validates the window handlers and screen
  copy path, not a physical mouse or a real chess platform.
- Capture can include any other window overlapping the rectangle. Only the
  Deuterium overlay's overlap is guarded; notifications, clocks and other
  applications are the user's responsibility.
- Raw PNG evidence can contain private screen content and is unencrypted in
  the per-user profile. Test synthetic content, not real platform screens, was
  used for this verification.
- The session format and settings schema are versioned and strict, but no
  recognition accuracy, game reconstruction accuracy, completion certainty or
  review quality has been measured yet. No comparison with competing products
  is claimed.

## Next actions

1. Implement board-square and piece recognition on captured frames with
   confidence reporting and explicit uncertainty; keep capture/analysis
   separation and never provide active-game advice.
2. Add legal-move validation and reconstruct the game from ordered verified
   positions; keep ambiguous recognition withheld rather than fabricated.
3. Add PGN generation with provenance and reliable completion verification.
4. Unlock Deuterium's shared analysis contract/cache and Game Review only from
   reliably verified completed games.
5. Extend the unified interface with capture controls, import/export and
   retained evidence; replace placeholder art only when the owner supplies it.
