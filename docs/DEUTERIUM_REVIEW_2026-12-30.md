# Deuterium — completion-gated capture review and full-game playback (2026-12-30)

Status: first capture-to-review integration and initial full-game review playback
implemented. A reconstructed game can enter the existing Tritium coach only
after completion is independently re-proved, and the resulting analysis is
stored with engine/pipeline provenance and review gating. The self-contained
review page now plays the complete reconstructed move sequence, offers
clickable move history with classification markers and critical-position
navigation, and retains the existing lesson-practice interaction. Evaluation
graphs, accuracy estimates, opening identification, full explanation modes,
variation exploration and the wider Game Review interface are **not**
implemented yet.

This is the fifth slice under the 2026-12-30 Deuterium directive, after overlay,
capture, recognition and legal reconstruction. Full-game playback is a later
extension recorded here. No Tritium search or Fusion source changed.

## What landed

Under `plugins/deuterium`:

- `coach.mjs`: analysis reports now include `engineIdentity` in addition to
  `engineVersion`. For a connected real engine this carries name, version,
  MultiPV limit and executable SHA-256. Existing report fields and reviewer
  behavior are unchanged. `analyze` also accepts `includeRecords`, which adds
  the full decision records without changing which lessons are selected; the
  default remains summary-only.
- `reconstruction.mjs`:
  - exports `classifyTerminalPosition(fen)`, isolating automatic completion
    evidence from claimable draws;
  - exports `readReconstructionResult`, which validates the cached
    reconstruction against the manifest, current recognition identity, saved
    PGN and completion flags.
- `capture-review.mjs`:
  - `prepareCaptureReview` validates the capture/reconstruction and re-proves
    the terminal result from the PGN before any engine use;
  - `reviewCaptureSession` runs the existing `coach.analyze` and shared analysis
    cache, includes all decision records, builds an engine- and
    pipeline-provenance bundle, derives the page's complete-game view and
    writes versioned review JSON/HTML under the session;
  - review files are keyed by a deterministic `reviewId` derived from reviewer
    version, complete engine identity, session ID, PGN SHA-256, side, depth,
    `full` and analysis contract versions. Repeating the same configuration
    reuses the same files; a different engine identity, depth, side or full
    setting writes a separate review record and preserves the earlier one.
- `practice.html`: when a capture review payload is present, it now opens the
  complete-game view while retaining the existing lesson board beneath it.
  It provides playback controls, keyboard stepping, move history with
  classification tags, critical-position cards, board expansion and the
  verified-ending footer.
- `cli.mjs`: `deuterium companion review SESSION_ID --engine PATH --side w|b
  [--depth 6] [--full] [--html NEW.html] [--profile ALIAS --consent]`.
  - checks completion gate **before** connecting the engine;
  - validates depth/side/profile-consent options;
  - writes derived review artifacts; optional `--html` copy uses exclusive
    create and refuses overwrite;
  - optional profile update happens only with both profile and consent flags.
- `package.json` includes `capture-review.mjs`; no new dependency.

## Completion gate

Before any engine is connected or search requested:

1. The capture must be `complete`.
2. Cached recognition must match the capture frame-log evidence.
3. A reconstruction must exist and match the current recognition result and
   saved PGN.
4. The reconstruction must report `status: "verified-complete"`,
   `reviewEligible: true`, `completion.verified: true`, and a result in
   `1-0`, `0-1` or `1/2-1/2`.
5. The PGN is parsed by the existing strict replay gate.
6. The final board is replayed and independently classified with
   `classifyTerminalPosition`; its reason and result must equal the claimed
   completion.

A missing, unverified, inconsistent or forged reconstruction fails closed. The
CLI performs the preflight before connecting an engine. Tests also call the
module directly with an engine whose `search` increments a counter and confirm
zero calls and no review artifacts on a locked game.

This is separation of recording and analysis: the capture pipeline never
launches the engine, and review cannot be reached from an active/incomplete or
uncertain game.

## Provenance and cache reuse

The stored review bundle contains:

- `schema: "deuterium-capture-review-v1"` and
  `reviewer: "deuterium-capture-reviewer-v1"`;
- deterministic `reviewId`, creation timestamp, and engine identity
  (name, version, MultiPV limit, binary SHA-256 when available);
- requested `side`, `depth`, `full`, MultiPV policy, cache mode, analysis
  request/result schema versions and report schema;
- capture/recognition/reconstruction schema and version identities, source
  session ID, capture counts and interval;
- completion proof and policy, reconstructed PGN and its SHA-256;
- the existing coach report including lessons/reinforce/records and its
  engineIdentity. Capture reviews always include decision records
  (`analysis.decisionRecords: true`) so the page can mark every assessed move;
  `--full` still controls lesson-summary detail and unshortened lines.

Engine identity is computed from the connected executable, while the shared
analysis cache remains keyed by engine identity + exact analysis request. This
lets a different binary SHA or search configuration be distinguished even when
the human-facing version string is the same. Exact UCI request/result evidence
stays in the shared local analysis cache. A separate Tritium NNUE network hash
is not currently exposed by the connection interface, so no network version is
invented; the executable SHA-256 identifies the complete engine build used.

The same configuration receives the same `reviewId`, reuses cached searches on
repeat and replaces only its own derived review files. A depth-6 review is
stored separately from the depth-5 review. This is the starting point for
historical/provenance-aware reanalysis, not a complete historical-analysis
manager.

## Full-game playback

`reviewCaptureSession` derives a page-only `captureGame` object (`schema:
"deuterium-game-review-view-v1"`) from the already-validated reconstruction and
the analysis:

- `side`, verified `result` and `reason`, `initialFen` and `finalFen`;
- `positions`: the starting position plus one entry per reconstructed ply,
  with FEN, ply number, SAN, mover colour, UCI and from/to squares;
- `marks`: one entry per analysed decision, with ply, kind and detail, taken
  from the review's decision records.

The generated HTML embeds `captureGame`; `practice.mjs` strips the top-level
`records` array from the embedded browser data, while the stored review JSON
retains the complete coach report. Capture reviews pass
`includeRecords: true` so every assessed move can be marked. `--full` remains a
separate option controlling lesson-summary detail and unshortened lines.

The browser page renders the full reconstructed game and adds:

- **First / Previous / Play / Next / Last** controls and Left/Right arrow-key
  stepping; Play starts from the beginning when the game is at its end and
  stops at the final position;
- a clickable SAN move history with the current move, last-move square
  highlights and classification tags such as **Allows mate**, **Missed mate**,
  **Uncertain**, **Good**, **Forced** and **Mating chance**;
- critical-position cards built from the existing ranked lessons. **Practice
  this position** jumps the replay to the position before that move and opens
  the existing lesson board there;
- an **Expand board / Collapse board** control for a larger replay pane.

This is an initial review experience built on the selected side's existing
coach records. The marker set covers only that side's assessed decisions, and
the critical list is the existing lesson summary, not an independently trained
critical-position ranker. It has no evaluation curve, calibrated accuracy
percentage, opening identifier, complete variation explorer or final unified
Game Review layout.

## Profile and privacy

- Without `--profile` and `--consent`, no player profile is read or written.
  Supplying only one is an error.
- With consent, the CLI uses the existing model's per-game evidence record and
  duplicate suppression; profile data still contains only the existing digest
  and five topic-risk observations, not PGN, FEN or raw frames.
- Analysis caches, review JSON and HTML are private local files under the user
  profile. No network access is used. The generated HTML is self-contained with
  its existing CSP and no external script/style/request URLs.
- Deleting a capture session removes its derived review files. A `--html` copy
  elsewhere is a separate file the user must manage.
- The review page contains game positions, engine lines and lesson feedback;
  treat copied HTML/JSON as private.

## Validation performed

- **Automated suite:** 50 tests. With `TRITIUM` unset, 47 pass and 3
  engine-dependent tests skip. With the worktree's compiled `Tritium.exe` 0.1.89,
  all 50 pass.
- **Completion gate tests:** unverified non-terminal game rejected; missing
  reconstruction rejected; an engine whose search counter would detect calls is
  never invoked; no review files are produced for locked sessions. A deliberately
  forged reconstruction that sets verified flags and a PGN result `1-0` on a
  non-terminal 1.e4 e5 board is rejected by independent terminal re-proof.
- **Review provenance/cache tests (deterministic fake engine):**
  - review JSON contains engine identity (name/version/MultiPV/binary SHA),
    PGN hash, capture/recognition/reconstruction versions and completion proof;
  - first review ran two searches, repeated identical review added zero searches;
  - a depth-6 review created a separate reviewId/path and preserved the earlier
    file;
  - HTML embedded the verified-capture footer, `captureGame` positions/marks and
    no external resources; its embedded browser report omitted top-level
    `records`, while the stored review JSON retained them;
  - stored JSON matches the returned review minus local path fields.
- **Full-game page data test:** the capture-review test asserts the schema,
  selected side/result/reason, all five positions for Fool's mate (start plus
  four plies), SAN and final-FEN agreement, and the `uncertain` and
  `allows-mate` markers at plies 1 and 3.
- **Browser interaction smoke:** a generated synthetic Fool's-mate review page
  was loaded as a local file in headless Chrome. The smoke verified the visible
  game section, four moves, two classification markers, verified-ending text,
  Next/Last/First, both arrow keys, move-list jumps, board expand and collapse,
  critical-position opening at ply 2, and Play autoplay advancing to the mate
  and stopping with the control reset to **Play**. A 1280×1100 screenshot was
  inspected for layout. This uses synthetic review data, not a real platform
  capture.
- **Coach option test:** `includeRecords: true` adds all decision records
  without changing the selected lesson summary.
- **Real-engine CLI test:** verified checkmate capture, local compiled Tritium
  analysis, consenting profile save, review JSON/HTML, `--html` copy and
  provenance all passed. Engine-dependent test; skipped when no engine is set.
- **Test maintenance:** the older CLI test's “no `.deuterium` folder without a
  profile” assertion was corrected to assert no player profile file, because the
  existing shared analysis cache legitimately creates the cache directory even
  without profile consent.
- No engine source or Fusion source changed; no engine benchmark was rerun.

## Honest limits

- Recognition/reconstruction correctness still bounds what can be reviewed;
  capability tests use synthetic capture fixtures plus a synthetic board captured
  through the real overlay path. No real chess-platform accuracy is claimed.
- Only automatic terminal completion is review-eligible. Resignation, timeout,
  agreed draws and claimable draws remain locked.
- Existing coach analysis evaluates only the selected side's moves and uses its
  provisional thresholds; deeper checks occur only under its existing
  uncertainty rules. It does not yet provide full-game evaluation curves,
  calibrated accuracy percentages, opening-name identification, complete move
  annotations for the opponent, all required explanation modes or a complete
  variation explorer.
- `practice.html` now has complete-game playback, move history and expandable
  board, but it remains an initial review page rather than the final Game Review
  experience required by the comprehensive directive.
- Review caches/stored results do not yet have a history browser or automatic
  reanalysis diffing. A separate NNUE network-version identifier is not exposed
  by the current engine connection.
- Optional independent-engine verification, player-model unification, Insights,
  puzzles/lessons/training and the unified interface remain future work.
- No strength or review-quality superiority claim is made.

## Next actions

1. Extend the current playback page into the complete Game Review experience:
   evaluation graph, accuracy metrics, opening identification, richer
   explanations and variation exploration, with opponent-side coverage where
   supported.
2. Add reliable completion evidence for resignation/timeout/draw events while
   keeping unverified games locked.
3. Enrich the analysis contract with any neural-network/model revision exposed by
   Tritium, and add six/both-sided evaluation curves and historical reanalysis
   provenance without duplicating analyses.
4. Reuse the verified pipeline for the unified player model, Insights and
   personalised training, keeping Tritium and Fusion independent.
