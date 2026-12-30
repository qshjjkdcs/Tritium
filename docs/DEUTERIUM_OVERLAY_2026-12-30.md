# Deuterium desktop companion — overlay slice (2026-12-30)

Status: first native overlay slice complete. Capture and board recognition are
the next separate slices. The comprehensive Deuterium directive of 2026-12-30
supersedes earlier ownership assignments; the desktop companion belongs to
Deuterium and Tritium remains independent.

Follow-up: the authorised capture slice later landed under
`plugins/deuterium/desktop` and is recorded in
`docs/DEUTERIUM_CAPTURE_2026-12-30.md`. Post-capture recognition later landed
and is recorded in `docs/DEUTERIUM_RECOGNITION_2026-12-30.md`; legal
reconstruction/PGN/completion later landed and is recorded in
`docs/DEUTERIUM_RECONSTRUCTION_2026-12-30.md`; and completion-gated capture
review later landed in `docs/DEUTERIUM_REVIEW_2026-12-30.md`. The table below
describes the original presentation-only overlay slice, not the current
capture, recognition, reconstruction and review capability.

## What this slice delivers

Under `plugins/deuterium`:

- `desktop/overlay.cpp` — Windows native Win32/GDI+ layered overlay. It is
  transparent, always-on-top, has no taskbar button, can show a user-supplied
  PNG/JPEG/BMP asset or a neutral labelled placeholder, is draggable, and exits
  from a right-click menu. Transparent pixels pass mouse input through.
- `desktop/deuterium-overlay.exe` — the tested x64 build of that source.
- `desktop/build.ps1` and `desktop/README.md` — reproducible MinGW build and
  usage/limits.
- `companion.mjs` — schema `deuterium-companion-settings-v1`, private atomic
  settings writes, launch-argument construction and detached launcher lookup.
- CLI commands: `companion enable [options]`, `disable`, `status`, `run`.
  The companion is off by default; `run` refuses while disabled. Settings live
  in `~/.deuterium/v1/companion.json` with owner-only file permissions and no
  engine/profile merging.
- Tests in `test.mjs` cover settings validation and round-trips, malformed
  values, launch arguments, the disabled CLI path, and (on Windows) the native
  renderer using the placeholder and a custom asset. No test opens a window or
  captures the screen.

## Requirement mapping for this slice

| Requirement | This slice |
| --- | --- |
| Optional activation through settings | `enabled` flag; off by default; explicit `enable`/`disable`/`run`. No login auto-start yet. |
| Desktop companion overlay | Native transparent topmost window; left-drag, right-click exit; placeholder or custom asset. |
| Custom asset support | `--asset PATH` (GDI+ supported image), with `--scale`/`--opacity`; no sprite states or animation yet. |
| Multi-monitor support | 1-based monitor selection for initial bottom-right placement, explicit coordinates, virtual-desktop clamping, dragging across monitors. No monitor-picker UI yet. |
| Lightweight background operation | No process runs until `companion run`; idle window is a single native process. No capture timer or service yet. |
| User-authorised screen capture | **Not implemented yet.** |
| Click-to-start / click-to-stop | **Not implemented yet** (belongs with capture). |
| Automatic board and piece recognition | **Not implemented yet.** |
| Legal validation, reconstruction, PGN, completion verification | **Not implemented yet.** |
| Immediate completed-game review | **Not implemented yet.** Review must remain locked until reliable completion verification exists. |
| Privacy controls | No capture, analysis, network access or engine-file access in this slice; private settings file; explicit launch. |
| Final pet design | Not defined here. The neutral runtime placeholder is explicitly provisional; owner art supplies the design later. |

## Validation

- MinGW-w64 GCC 16.2.0 build: pass, with `-Wall -Wextra`; executable generated.
- Native renderer self-test: exit 0 for placeholder and custom-asset cases; PNG
  outputs have the correct PNG signature. The 300x170 placeholder preview was
  visually checked for transparent corners and clear placeholder labelling.
- Layered-window smoke run (`--smoke-ms 1200 --opacity 0.9`): exit 0.
- `node --test test.mjs` from `plugins/deuterium`: 24 passed, 2 environment
  skips (the two pre-existing engine-dependent gates).
- No Tritium engine source file was changed by this slice. No engine benchmark
  was rerun for this overlay-only change.

## Next actions

1. Add an explicit capture-region selection and user-authorised capture loop,
   with visible recording state, local-only storage and a clear stop control.
2. Add chessboard and piece recognition on the authorised capture, with
   confidence/uncertainty and no active-game advice.
3. Add completed-game reconstruction, legal validation, PGN generation and
   reliable completion verification.
4. Wire verified games into Deuterium's existing review/analysis contract; only
   unlock review after completion verification.
5. Add the settings/controls to the unified Deuterium interface and replace the
   placeholder with owner-supplied assets when provided.
