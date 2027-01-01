# Deuterium — saved-review history and read-only comparison (2027-01-01)

Status: bounded follow-up slice stacked on PR #116 (`502ca3a`, based on PR #114
head `6cf267c`). It exposes the multiple saved capture reviews produced by the
review-identity work and lets the user compare them read-only without running
new engine analysis. No Tritium engine or Fusion source changed.

## What landed

Under `plugins/deuterium`:

- `interface.mjs`:
  - capture review summaries now include `cache`, `counts`, `decisionCount`
    and summarized `lessons` (ply, played, topic, kind, line, exercise, prior
    games/risk/repeated/hint) alongside the existing engine/personalization/
    historical metadata; reviews are ordered by creation time then ID;
  - added local GET endpoints:
    - `GET /api/captures/<id>/reviews` — schema
      `deuterium-review-history-v1` with the session's saved review summaries;
    - `GET /api/captures/<id>/reviews/compare?left=<reviewId>&right=<reviewId>`
      — schema `deuterium-review-diff-v1`: changed metadata fields with
      left/right values (engine, personalization, side, depth, full, cache,
      counts, decisions) plus added/removed/changed lessons matched by
      ply/played/topic; returns `newEngineAnalysis: false`;
  - validates session/review IDs, only reads regular non-symlink review JSON
    files under that session's `derived/` directory, and never starts an engine
    or writes files.
- `interface.js` / `interface.css`:
  - when a capture has at least two valid saved reviews, the card shows an
    expandable **Compare saved reviews (N)** box with accessible labelled
    left/right selects and a compare button;
  - the comparison result shows changed fields and added/removed/changed
    lessons using DOM `textContent` only, with no reload and no new engine
    analysis.
- Tests:
  - new interface test creates synthetic unpersonalized and personalized
    reviews for one verified capture and verifies the review list metadata,
    comparison output (`changed` includes `personalization`, not `engine` or
    `counts`; lesson prior changes from 0/prompt to 3/guided), missing/invalid/
    unknown review ID refusals (400/404), and the page script wiring;
  - full suite remains bounded synthetic fixtures/fake engines plus the
    existing compiled-engine checks.

## Validation performed

- `plugins/deuterium`, Node v24.15.0, Windows:
  - `node --test test.mjs` (TRITIUM unset) → **67 tests: 63 passed, 0 failed,
    4 engine-dependent skips**.
  - With `TRITIUM` set to the existing compiled `Tritium.exe` from the PR #108
    worktree (no rebuild) → **67 tests: 67 passed, 0 failed, 0 skipped**.
- Author-run synthetic headless Chrome CDP smoke (isolated temp home, fake
  engine review fixtures, no real capture/overlay/engine): page loaded with a
  `Compare saved reviews (2)` box (2 options per select), compare button
  displayed `Changed fields: personalization... Lessons: 0 added, 0 removed,
  1 changed` with `prior 0 games, prompt → prior 3 games, guided` and status
  “Compared saved reviews without running new engine analysis.”; 0 runtime
  exceptions. This is developer-run synthetic evidence, not independent GUI
  verification.

## Honest limits

- Comparison is metadata/lesson-level over saved review JSON; it does not diff
  raw engine lines, evaluate new positions, render a graphical history
  timeline, or expand into the full Game Review UI.
- Review JSON/HTML and comparison output remain private local files/data; no
  upload or external request is made.
- Only two reviews are compared at a time; reviews for different capture
  sessions or invalid/unknown IDs are refused.
- Independent keyboard/visual verification remains Terra's scope; synthetic
  author-run checks are not a substitute.

## Next actions

1. Add review-history selection/diffing UI polish (list all metadata, diff
   engine/model identity) and verify keyboard/accessibility independently once
   browser tooling is available.
2. Continue Deuterium roadmap: confirmed runtime model digest from the engine to
   safely re-enable real analysis-cache reuse, complete Game Review UI
   (evaluation graph, accuracy with uncertainty, openings, variation explorer,
   explanations), real-theme recognition calibration on licensed screenshots,
   and completion evidence for resignation/timeout/draw.
