# Deuterium — unified companion, capture and review control interface (2027-01-01)

Status: first local-only unified Deuterium control interface landed on the
Deuterium stream, based on draft PR #108 head `00c68be`. It wires the existing
companion settings, capture-session list, recognition, reconstruction and
completion-gated review pipeline into one self-contained page served by
`deuterium companion interface [--engine PATH] [--port N]`. The slice includes
security hardening from review: trusted CLI-only engine config, per-launch
mutation session token, local-only asset validation, fixed overlay executable,
refusal to delete active recordings, and explicit launch/recording/review
semantics. The shared completion gate now re-replays the current recognized
frames and requires frame/move/final-board/PGN/evidence agreement before review
can connect an engine (applies to both the existing CLI and this interface).
No Tritium engine search/evaluation or Fusion source changed.

## What landed

Under `plugins/deuterium`:

- `interface.mjs` — local-only HTTP server (loopback only) exposing:
  - `GET /`, `/interface.js`, `/interface.css` — page assets with strict CSP
    (`default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'`),
    no inline scripts/styles and no external resources; the HTML response carries
    the per-launch session token only in a same-origin meta tag (`__DEUTERIUM_SESSION__`
    placeholder replaced at serve time), never in URLs or logs;
  - `GET /api/status` — companion settings, overlay availability, trusted review
    engine configured boolean (no path), platform, and capture sessions with
    derived recognition/reconstruction/review metadata and review HTML links;
  - `POST /api/settings` — explicit-consent `enable`, `disable`, validated
    `update` (asset, opacity, scale, capture interval, monitor, x/y),
    `select-region`, `clear-region` and `run`; all writes reuse
    `validateCompanionSettings`/`writeCompanionSettings`; enabling requires
    `consent: true`; unknown fields are rejected; asset paths must be absolute
    local paths and are rejected syntactically before file access if they are
    URLs/device paths, UNC/network paths or relative; then `lstat` rejects
    missing files, non-files and symbolic links; capture never starts
    automatically;
  - `POST /api/captures` — explicit-confirm `delete` (refused while a session
    is still `recording`), `recognize` (auto/w/b), `reconstruct`, and
    completion-gated `review` (side, depth 4–10, full flag, optional profile
    alias plus consent); unknown fields (including `enginePath`) are rejected.
    Recognition, reconstruction, review and confirmed deletion are serialized
    both within one server and across processes via the shared per-session
    lock in `companion.mjs`. Once a writer holds the lock, a delete sent — from
    the same server, a second server sharing the capture root, or `companion
    delete-capture ID --confirm` — is refused busy (HTTP 409 / non-zero CLI)
    and leaves the session and its files intact; a retry after the action
    finishes removes all files, so an in-flight review cannot recreate derived
    files after the session folder was removed. If deletion wins while review
    is still connecting to the engine (before it holds the lock), review fails
    preflight with 409 and zero searches without recreating files.
    The trusted local engine path comes only from CLI `--engine PATH`, is
    validated as an existing regular file at startup, and is never accepted
    from a request body. The review action calls `prepareCaptureReview` at
    action time before `connect`; that preflight re-runs the shared read-only
    frame replay, so unverified/incomplete/forged/stale games and
    uncertain/altered recognized frames are refused with zero engine
    connections and zero new review artifacts;
  - `GET /api/captures/<id>/review/<reviewId>/html` — serves a generated
    capture-review page from that session's `derived/` directory only, with
    CSP header; cached reviews whose reconstruction is missing/invalid/changed
    or whose PGN hash no longer matches the current verified reconstruction are
    labelled `historical: true`, `current: false` in status and in the UI
    ("Historical review recorded against earlier capture evidence"), keeping
    old HTML viewable without presenting it as current verified evidence;
  - API write security: loopback `Host` match, matching `Origin`,
    `application/json`, and per-launch session token in `X-Deuterium-Session`
    (constant-time comparison). Only 127.0.0.1 binding is allowed; token is
    generated with `randomBytes(32)` and is not included in status responses,
    logs or URLs;
  - every API action reuses the existing modules (`readCompanionSettings`,
    `recognizeCaptureSession`, `reconstructCaptureSession`,
    `prepareCaptureReview`, `reviewCaptureSession`, `connect`, profile
    `readProfile`/`update`).
- `interface.html`, `interface.js`, `interface.css` — self-contained local
  page (light Deuterium layout matching the existing review page) with
  labelled controls, `role="status"` messaging, explicit confirmations for
  enabling and deleting captures, a locked review fieldset until completion
  is verified and until a review engine is configured on the CLI, no engine
  path input in the browser, recording badges labelled **Recording stopped**,
  explicit text that disabling only changes future launches and that an
  already-running overlay is exited from its right-click menu, explicit text
  that recording stopped is separate from review eligible, and privacy/limits
  text. DOM built with `textContent` only.
- `cli.mjs` — new command:
  `deuterium companion interface [--engine PATH] [--port N]` (default port 0
  = random local port, prints URL without secrets, Ctrl+C stops). `--port`
  validates 0..65535; `--engine` must resolve to an existing regular file
  before the server starts. The usage line documents both options.
- `companion.mjs` — `deleteCaptureSession` validates the manifest and refuses
  deletion while `status === 'recording'` (applies to both CLI and interface).
  Added `withCaptureSessionLock(sessionId, task, { root })`: a per-session
  exclusive marker under `<capture-root>/.session-locks/` (ignored by session
  listing) using atomic `open(..., 'wx')` carrying a unique owner token.
  Acquisition is **fail-closed**: an existing marker is never automatically
  removed (stale-marker cleanup raced with a successor acquiring the same
  marker), so a crashed process leaves an abandoned marker that must be removed
  manually only after confirming all users of that session have stopped.
  Release removes the
  marker only when it still carries this holder's token, so an old holder never
  deletes a successor's marker. `deleteCaptureSession` holds this lock across
  manifest validation and `rm`, so deletion cannot interleave with any writer
  across servers or CLI processes.
- `recognition.mjs`, `reconstruction.mjs`, `capture-review.mjs` — the
  recognize, reconstruct and review writers acquire the same per-session lock
  for their entire operation, including engine analysis in review and derived
  output publication. If a session is deleted before a writer acquires the
  lock, its preflight fails before creating files; while a writer holds the
  lock, deletion from any process is refused busy with the session intact.
- `reconstruction.mjs` — extracted a shared read-only `replayRecognizedFrames`
  used by reconstruction and `readReconstructionResult`: every saved frame must
  be recognized, duplicate placements are skipped, and each distinct placement
  must be reached by exactly one legal move. Reading a cached reconstruction now
  re-derives the moves, final placement/FEN/side to move, frame counts,
  completion evidence and PGN from the current recognized frames and requires
  an exact match with the stored record and both PGN copies. Any uncertain
  frame, repeated/altered final placement, changed move list, different legal
  mate PGN or mismatched completion evidence is rejected before review can
  connect an engine or write artifacts. This fixes the shared #108 gate blocker
  for the existing CLI as well as the interface.
- `package.json` — includes the new interface files in packed `files`.

## Requirement mapping

| Requirement | This slice |
| --- | --- |
| Overlay settings in a unified Deuterium interface | Companion enable/disable, asset path, opacity, scale, capture interval, monitor, x/y, region state, run overlay |
| User-authorised capture controls | Select/clear capture region via existing selector; explicit click-to-run overlay; visible enabled/disabled state; no auto-start; disabling changes future launches only and overlay Exit stays discoverable |
| Capture library controls | List sessions with status/region/frames/samples and derived recognition/reconstruction/review state; explicit-confirm deletion; active recording never deletable |
| Action serialization and stale reviews | Delete/recognize/reconstruct/review share the per-server busy guard plus a per-session cross-process lock across servers and CLI (busy delete 409 / non-zero CLI, session intact); reviews for stale/invalid/changed reconstruction are marked historical in status/UI instead of presented as current |
| Recognize / reconstruct actions | Wired to existing local recognition and reconstruction with orientation and completion status; no engine call |
| Completion-gated review | Trusted engine path only from CLI launch config; `prepareCaptureReview` re-run at action time before connecting Tritium; locked/stale/forged games refused with zero connections; review HTML linked |
| Frame-to-PGN agreement | Shared read-only replay of current recognized frames validates moves, final board, frame counts, completion evidence and both PGN copies; uncertain/changed frames or alternate legal-mate PGNs keep review locked before any engine connection |
| Privacy and local-only operation | Loopback binding, Host/Origin/Content-Type/session-token checks, strict CSP, no external URLs, no uploads, no raw capture PNGs served, no telemetry, local-only asset validation |
| Launch/recording/review semantics | Disable only affects future launches; overlay Exit discoverable in UI/docs; "Recording stopped" badge and text explicitly separate from "review eligible" |
| No active-game advice | Stated in page and privacy metadata; pipeline remains post-game/completed-capture only |
| Unified Game Review UI / insights / puzzles | Still ahead; this is the settings/capture/review control surface, not the full Game Review experience |

## Validation performed

- Automated suite in `plugins/deuterium` (Node v24.15.0, Windows):
  `node --test test.mjs` → **62 tests: 59 passed, 0 failed, 3 skipped**
  (the 3 pre-existing `TRITIUM` engine-dependent skips with `TRITIUM` unset).
  With `TRITIUM` set to the existing compiled `Tritium.exe` from the PR #108
  worktree (no engine rebuild), the same command → **62 tests: 62 passed,
  0 failed, 0 skipped**, including the compiled-engine review CLI test.
  Interface tests cover:
  - local page/CSP/no external URLs, accessible control IDs/labels/notes,
    session-token meta tag present and placeholder removed, token absent from
    status JSON, 403 for wrong Origin/content type/missing Origin/Host/missing
    or wrong session token;
  - opt-in enable requiring consent, malformed/unknown field rejection
    (including `overlayPath`), local asset acceptance and refusal of URL/UNC/
    relative/missing paths before settings writes, atomic schema-v2
    persistence, run/disabled behavior, injected region selection temp-file
    cleanup, clear region, disable;
  - unauthorized mutations (settings enable/run/select-region, capture delete)
    refused with 403 before settings file creation, launch/selector invocation
    or deletion;
  - capture listing newest-first with missing/invalid/available derived state,
    recording session handling, confirmed deletion, path-traversal refusal,
    and refusal to delete a `recording` session (409, directory preserved);
  - full synthetic pipeline through the API: recognize → reconstruct
    (checkmate `0-1`) → request-body `enginePath` rejected (400) → interface
    without configured engine refuses review (409, zero connections) → locked
    unverified game refused before engine connect → personalization validation
    before connect → verified review using configured trusted engine path with
    fake engine/provenance/profile saved → review HTML served with CSP and no
    external URLs → cache reuse and duplicate profile suppression → review
    metadata in status → action-time gate re-proof after deleting the
    reconstruction PGN (409, zero new connections/searches/artifacts) →
    confirmed deletion;
  - busy-deletion race regression: review is paused mid-search, confirmed
    delete returns 409 and preserves `session.json`; after review completes the
    two review files exist, the retried delete returns 200 and removes the
    folder, and status reports an empty capture list with no `capturesError`;
  - cross-process deletion regressions: with review paused mid-search, a
    confirmed delete through a second server sharing the capture root returns
    409 and leaves both sessions intact, and `node cli.mjs companion
    delete-capture ID --confirm` exits non-zero with the session intact; after
    review completes, the retried delete (server or CLI) returns success, removes
    the session folder and all derived files, keeps the other capture listed,
    and reports no `capturesError`;
  - writer lock regression: while the shared per-session lock is held,
    recognize, reconstruct and delete are refused busy with no derived files
    created; after release each completes and delete removes the lock marker and
    session folder;
  - fail-closed lock handoff regressions: an abandoned marker with a dead pid
    makes five concurrent delete/recognize/reconstruct attempts all refuse busy
    and preserves the marker and session; after manual marker removal five
    concurrent deletes serialize with exactly one success and the other capture
    still listed; a holder whose marker was replaced by a successor token does
    not delete the successor marker on release, and a busy delete preserves the
    active holder's marker unchanged;
  - stale-review labeling: a saved review is current while the verified
    reconstruction matches and becomes `historical: true`, `current: false`
    (HTML still available, labelled historical in UI) once the reconstruction
    PGN is missing/invalid;
  - `companion interface --port 0` CLI prints a local URL with no session
    token in output/URL and serves status with isolated temporary home (no
    settings file created); absent `--engine` path fails before starting.
  - shared frame-to-PGN gate regression: cached checkmate with a now-uncertain
    last frame, a final placement repeated from the previous nonterminal board,
    and a different legal mate PGN (f4 instead of f3) are all rejected by
    `prepareCaptureReview` and `reviewCaptureSession` with zero engine searches
    and zero review artifacts; the interface review action also refuses the
    uncertain-last-frame case with zero connections and marks cached
    reconstruction status invalid until the recognition evidence is restored.
- Browser smoke (isolated temporary home, synthetic page, existing compiled
  Tritium path supplied only via CLI `--engine`, not used):
  - headless Chrome loaded the hardened page under CSP in the earlier layout
    pass; CDP interaction smoke confirmed `Local only`, `Disabled`, session
    meta token present, zero engine-path inputs, the new launch/review notes,
    saved opacity 0.75 via a real same-origin POST with the session header
    (`Settings saved.`), accepted the enable confirmation (`Companion
    enabled...`), and persisted schema-v2 `companion.json` with
    `enabled: true, opacity: 0.75` in the temporary home. No real game
    content, captures, overlay windows or engine processes were used.
  - full synthetic headless Chrome CDP check at `c9bf699` (isolated temp home,
    synthetic recording session plus synthetic verified Fool's-mate review
    generated with a fake engine; no real capture, overlay or engine process
    started): 19 form controls all labelled, 0 engine-path inputs; 31-step Tab
    traversal reached asset/opacity/save/enable/select-region/clear-region and
    the verified card's Recognize/Reconstruct/Delete/Review-game controls; the
    recording card had every action disabled and its Delete was not tabbable;
    saved review playback under the interface CSP route showed Starting
    position / 4 plies, Next → Ply 1 f3, Last → Ply 4 Qh4#, ArrowLeft → Ply 3
    g4, ArrowRight → Ply 4 Qh4#, First → Starting position, Expand/Collapse
    board label/aria toggle, and Play → Pause/aria-pressed then autoplay to the
    mate and reset to Play/aria-pressed false with next/last disabled; zero
    runtime exceptions. After deleting the current reconstruction PGN and
    reloading, the review link became **Open historical review** with the
    historical class and Review game disabled.
  - working browser invocation without Playwright: launch an installed Chrome
    with `--headless=new --disable-gpu --no-first-run --remote-debugging-port=0
    --user-data-dir=<temporary profile>`, read `DevToolsActivePort`, and drive
    the DevTools endpoint with Node 24's built-in WebSocket; serve the
    interface with an isolated temporary `HOME`/`USERPROFILE` and synthetic
    fixtures. Do not include session tokens, local paths or private data in
    shared evidence.
- Independent review (Astra) cleared the deletion/publication hold at code head
  `4e233e5` on #108 `00c68be`: clean archive `node --test test.mjs` 62/62 with
  #108 Tritium; the reusable handoff harness passed 3/3; zero entries across
  100 attempts on an abandoned marker; deletion winning during engine
  connection gave review 409 with zero searches and no recreated files; a
  failed search released its marker for a clean retry. This clears the
  reviewed Deuterium overlay change only; the owner retains merge authority.
- No real chess-platform capture accuracy is claimed. No Tritium engine or
  Fusion source changed; no engine benchmark was rerun.

## Honest limits

- The interface is a local web page, not a packaged desktop window; it reuses
  the existing plugin CLI/modules and requires Node 22+ on the installed
  system (same as the rest of the Deuterium plugin).
- Companion `disable` only writes the disabled setting; an overlay process
  already running is not killed (same behavior as the CLI). The UI and docs
  make this explicit and point to the overlay right-click **Exit overlay**.
- Asset paths must be absolute local paths; UNC/network paths, URLs, relative
  paths and symbolic links are rejected. This is stricter than the CLI (which
  still accepts any existing file path); the interface is the browser-exposed
  surface.
- The interface lists metadata only and does not display raw capture PNGs or
  a capture-picker preview. Existing overlay/region selector remains the
  capture experience.
- Review is limited to the existing completion gate (automatic checkmate,
  stalemate, insufficient material) and existing selected-side coach analysis;
  it does not add evaluation graphs, accuracy estimates, opening
  identification, variation explorer, insights or puzzles.
- Cached reconstructions are deliberately bound to the current recognized
  frames and stored record; changing recognition evidence invalidates the
  cached reconstruction and requires re-running reconstruction before review.
- Historical review HTML remains viewable by link and is clearly labelled
  historical when its evidence is stale; it is not regenerated and no new
  engine analysis runs on stale evidence.
- Cross-process protection uses atomic fail-closed lock markers under the local
  capture root; an abandoned marker from a crashed process blocks the session
  until an operator removes it manually after confirming all users of that
  session have stopped. It targets cooperating Deuterium processes sharing a
  local filesystem on one host, not network shares.
- Browser smoke used synthetic fixtures and fake engine data only; real
  platform recognition accuracy, visual verification across themes and the
  full Game Review UI remain for Terra/owner review.

## Next actions

1. Terra visual/accessibility verification of the interface with synthetic
   capture fixtures and the completion-gated review flow; report defects to
   the Deuterium owner. Keep local paths and screenshots out of shared
   evidence.
2. Extend the unified interface with capture library details/import-export,
   player-profile summary and the complete Game Review experience
   (evaluation graph, accuracy, openings, variation exploration) on top of the
   existing verified pipeline.
3. Keep the completion gate strict for resignation/timeout/draw evidence and
   real-theme recognition calibration; never claim accuracy from synthetic
   fixtures.
