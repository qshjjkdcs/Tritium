# Deuterium — unified companion, capture and review control interface (2027-01-01)

Status: first local-only unified Deuterium control interface landed on the
Deuterium stream, based on draft PR #108 head `00c68be`. It wires the existing
companion settings, capture-session list, recognition, reconstruction and
completion-gated review pipeline into one self-contained page served by
`deuterium companion interface [--port N]`. No Tritium engine search/evaluation
or Fusion source changed.

## What landed

Under `plugins/deuterium`:

- `interface.mjs` — local-only HTTP server (loopback only) exposing:
  - `GET /`, `/interface.js`, `/interface.css` — page assets with strict CSP
    (`default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'`),
    no inline scripts/styles and no external resources;
  - `GET /api/status` — companion settings, overlay availability, platform,
    and capture sessions with derived recognition/reconstruction/review
    metadata and review HTML links;
  - `POST /api/settings` — explicit-consent `enable`, `disable`, validated
    `update` (asset, opacity, scale, capture interval, monitor, x/y),
    `select-region`, `clear-region` and `run`; all writes reuse
    `validateCompanionSettings`/`writeCompanionSettings`; enabling requires
    `consent: true`; asset paths must exist as regular files; capture never
    starts automatically;
  - `POST /api/captures` — explicit-confirm `delete`, `recognize` (auto/w/b),
    `reconstruct`, and completion-gated `review` (engine path, side, depth
    4–10, full flag, optional profile alias plus consent);
  - `GET /api/captures/<id>/review/<reviewId>/html` — serves a generated
    capture-review page from that session's `derived/` directory only;
  - same-origin checks: API writes require matching loopback `Host`, matching
    `Origin` and `application/json`; only 127.0.0.1 binding is allowed;
  - every API action reuses the existing modules (`readCompanionSettings`,
    `recognizeCaptureSession`, `reconstructCaptureSession`,
    `prepareCaptureReview`, `reviewCaptureSession`, `connect`, profile
    `readProfile`/`update`). The review action calls `prepareCaptureReview`
    before `connect`, so an unverified/incomplete/forged game is refused with
    zero engine connections and zero review artifacts.
- `interface.html`, `interface.js`, `interface.css` — self-contained local
  page (light Deuterium layout matching the existing review page) with
  labelled controls, `role="status"` messaging, explicit confirmations for
  enabling and deleting captures, a locked review fieldset until completion
  is verified, and privacy/limits text. DOM built with `textContent` only.
- `cli.mjs` — new command:
  `deuterium companion interface [--port N]` (default port 0 = random local
  port, prints the URL, Ctrl+C stops). `--port` validates 0..65535.
- `package.json` — includes the new interface files in packed `files`.

## Requirement mapping

| Requirement | This slice |
| --- | --- |
| Overlay settings in a unified Deuterium interface | Companion enable/disable, asset path, opacity, scale, capture interval, monitor, x/y, region state, run overlay |
| User-authorised capture controls | Select/clear capture region via the existing selector; explicit click-to-run overlay; visible enabled/disabled state; no auto-start |
| Capture library controls | List sessions with status/region/frames/samples and derived recognition/reconstruction/review state; explicit-confirm deletion |
| Recognize / reconstruct actions | Wired to existing local recognition and reconstruction with orientation and completion status; no engine call |
| Completion-gated review | Engine path/side/depth/full/profile+consent controls; server preflights `prepareCaptureReview` before connecting Tritium; locked games refused with zero connections; review HTML linked |
| Privacy and local-only operation | Loopback binding, Host/Origin/Content-Type checks, strict CSP, no external URLs, no uploads, no raw capture PNGs served, no telemetry |
| No active-game advice | Stated in page and privacy metadata; pipeline remains post-game/completed-capture only |
| Unified Game Review UI / insights / puzzles | Still ahead; this is the settings/capture/review control surface, not the full Game Review experience |

## Validation performed

- Automated suite in `plugins/deuterium` (Node v24.15.0, Windows):
  `node --test test.mjs` → **55 tests: 52 passed, 0 failed, 3 skipped**
  (the 3 pre-existing `TRITIUM` engine-dependent skips with `TRITIUM` unset).
  With `TRITIUM` set to the existing compiled `Tritium.exe` from the PR #108
  worktree (no engine rebuild), the same command → **55 tests: 55 passed,
  0 failed, 0 skipped**, including the compiled-engine review CLI test.
  New interface tests cover:
  - local page/CSP/no external URLs, accessible control IDs and labels,
    privacy status, 403 for wrong Origin/content type/missing Origin/Host,
    404 for unknown paths;
  - opt-in enable requiring consent, malformed/unknown field rejection,
    atomic schema-v2 persistence, run/disabled behavior, injected region
    selection temp-file cleanup, clear region, disable;
  - capture listing newest-first with missing/invalid/available derived state,
    recording session handling, confirmed deletion and path-traversal refusal;
  - full synthetic pipeline through the API: recognize → reconstruct
    (checkmate `0-1`) → locked unverified game refused before engine connect
    → personalization validation before connect → verified review with fake
    engine/provenance/profile saved → review HTML served with CSP and no
    external URLs → cache reuse and duplicate profile suppression → review
    metadata in status → confirmed deletion;
  - `companion interface --port 0` CLI prints a local URL and serves status
    with isolated temporary home (no settings file created).
- Browser smoke (isolated temporary home, synthetic page):
  - headless Chrome loaded the page at 1280×1400 and rendered `Local only`,
    `Disabled`, capture count 0 and the empty-capture message; screenshot
    inspected for layout.
  - Chrome DevTools Protocol interaction smoke confirmed the real browser
    loaded under CSP, saved opacity 0.75 (POST accepted same-origin),
    accepted the enable confirmation dialog, and persisted schema-v2
    `companion.json` with `enabled: true, opacity: 0.75` in the temporary
    home. No real game content, captures, overlay windows or engine processes
    were used.
- No real chess-platform capture accuracy is claimed. No Tritium engine or
  Fusion source changed; no engine benchmark was rerun.

## Honest limits

- The interface is a local web page, not a packaged desktop window; it reuses
  the existing plugin CLI/modules and requires Node 22+ on the installed
  system (same as the rest of the Deuterium plugin).
- Companion `disable` only writes the disabled setting; an overlay process
  already running is not killed (same behavior as the CLI).
- Relative asset paths are resolved against the server process working
  directory; absolute paths are recommended in the UI.
- The page lists metadata only; it does not display raw capture PNGs or a
  capture-picker preview. Existing overlay/region selector remains the capture
  experience.
- Review is limited to the existing completion gate (automatic checkmate,
  stalemate, insufficient material) and existing selected-side coach analysis;
  it does not add evaluation graphs, accuracy estimates, opening
  identification, variation explorer, insights or puzzles.
- Browser smoke used synthetic fixtures and fake engine data only; real
  platform recognition accuracy, visual verification across themes and the
  full Game Review UI remain for Terra/owner review.

## Next actions

1. Terra visual/accessibility verification of the interface with synthetic
   capture fixtures and the completion-gated review flow; report defects to
   the Deuterium owner.
2. Extend the unified interface with capture library details/import-export,
   player-profile summary and the complete Game Review experience
   (evaluation graph, accuracy, openings, variation exploration) on top of the
   existing verified pipeline.
3. Keep the completion gate strict for resignation/timeout/draw evidence and
   real-theme recognition calibration; never claim accuracy from synthetic
   fixtures.
