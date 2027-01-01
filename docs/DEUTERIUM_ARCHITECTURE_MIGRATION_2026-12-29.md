# Deuterium architecture migration — 2026-12-29

Status: analysis foundations plus overlay, capture, recognition, reconstruction, completion-gated capture review and initial full-game playback landed
Baseline: `origin/develop` `a745573` (after PR #104)
Worktree: `tritium-deuterium-architecture`

## Audit

Deuterium is currently a standalone Node plugin under `plugins/deuterium`:

- `engine.mjs`: serialized UCI adapter (`connect`) and MultiPV score/variation
  comparison (`compare`);
- `coach.mjs`: strict completed-PGN replay, shallow/deep mate and score
  decisions, summarisation and optional profile update;
- `model.mjs`: opt-in local profile schema 1, five topic observations, Beta
  smoothing, drill history validation and atomic writes;
- `curriculum.mjs`, `practice.mjs`, `positions.mjs`: 30 tactical starting
  positions, spaced review scheduling, static practice pages and downloadable
  result handling;
- `cli.mjs`, `practice.html`: review, drill, record, inspect, export/delete
  commands and the current static review/practice page.

No separate Tritium Insights, Advanced Game Review, Desktop Companion,
move-explanation or unified-coach source exists on `origin/develop` to
physically move. The current human-facing functionality already lives in
Deuterium. Future human-facing functionality must be added there rather than
to the engine.

Verified engine side: Tritium is a high-performance alpha-beta/NNUE engine with
UCI/MultiPV analysis interfaces and no dependency on Deuterium. That
must stay true.

## Ownership boundary

| Area | Owner |
| --- | --- |
| NNUE evaluation, alpha-beta/search, time management, search experiments, MCTS/hybrid | Tritium |
| Distributed training/search workloads, resource scheduling | Tritium Fusion |
| Game review, move explanation, Insights, puzzles, lessons, spaced training, adaptive opponents, player profile | Deuterium |
| Screen capture, chessboard recognition, desktop companion, local game library | Deuterium |
| Shared engine communication | Versioned Tritium analysis contract consumed by Deuterium |

## First code slice (this worktree)

Added `plugins/deuterium/analysis.mjs`:

- `deuterium-analysis-request-v1`: position command, depth, MultiPV and
  perspective;
- `deuterium-analysis-result-v1`: engine name/version/MultiPV limit, request,
  UCI lines, best move and optional timestamp;
- `engineIdentity`, `parseEngineVersion`, `analysisRequestKey` and
  `analysisFingerprint` for provenance/cache identity;
- strict validation for request/result records and MultiPV capacity.

Updated:

- `engine.mjs` now exposes parsed engine version and MultiPV limit;
- `connect` also records the executable SHA-256, so cached analyses cannot be
  shared across different engine builds with the same version string;
- `coach.mjs` report carries engine identity plus request/result contract
  versions;
- `package.json` includes the new module in packed files;
- `test.mjs` covers metadata, validation, cache/fingerprint keys and rejection
  paths.

Validation: `node --test test.mjs` from `plugins/deuterium`: 20 tests total,
18 passed, 2 skipped (engine-dependent environment gates). No visual design,
asset or layout changes were made.

Follow-up slice: added `analysis-cache.mjs` with a local per-engine/request
fingerprint cache, atomic private writes and cache-reuse tests. The test total
is 21 with 19 passing and 2 environment skips. The cache wrapper is not yet
wired into `coach.analyze`; that wiring should wait until the engine identity
(name/version/MultiPV limit/binary SHA-256) and request contract are recorded in
game analysis provenance.

## Phased migration

1. **Foundations (in progress):** versioned analysis contract; engine
   provenance; shared cache key; preserve existing CLI/profile behavior.
2. **Analytical foundation:** route coach/review through the shared request
   contract, add persistent analysis cache and game database metadata; retain
   existing strict PGN validation and engine comparisons.
3. **Player intelligence:** unify existing schema-1 game/drill observations
   into a versioned shared player model with migrations; no statistics without
   sample-size/uncertainty fields.
4. **Game review and explanations:** extend the existing review report with
   multi-pass/critical-position analysis and verified explanation evidence.
   Keep original PGN immutable; mark uncertain reconstructions.
5. **Insights/puzzles/training:** aggregate shared analytical records, generate
   verified exercises and schedule them; reuse one analysis cache.
6. **Desktop companion:** add later as opt-in capture and recognition modules
   under Deuterium; no visual design or pet assets in this phase.
   - **2026-12-30:** first slice landed — a native opt-in placeholder/asset
     overlay, private `companion.json` settings and `deuterium companion`
     enable/status/run/disable commands. Capture, board recognition, game
     reconstruction and review gating are still ahead. See
     `docs/DEUTERIUM_OVERLAY_2026-12-30.md`.
   - **2026-12-30 (later):** authorised capture landed — physical-pixel region
     selector, left-click/menu start and stop, visible REC state, overlap guard,
     deduplicated local PNG samples with a frame log and session manifest,
     schema v2 settings with v1 migration, and CLI listing/confirmed deletion.
     Recognition, reconstruction, PGN, completion verification and review
     gating remain ahead. See `docs/DEUTERIUM_CAPTURE_2026-12-30.md`.
   - **2026-12-30 (later):** post-capture recognition landed — dependency-free
     PNG codec, axis-aligned board detection, initial-position calibration,
     template-based piece placement with explicit uncertainty, and a strict
     `companion recognize` path for completed sessions only. Synthetic
     validation only; game reconstruction, legal validation, PGN, completion
     verification and review gating remain ahead. See
     `docs/DEUTERIUM_RECOGNITION_2026-12-30.md`.
   - **2026-12-30 (later):** legal reconstruction/PGN/completion landed —
     cached recognition is validated against capture evidence, every saved
     frame must be recognized, exactly one legal move must connect each
     distinct placement, versioned JSON/PGN are written, and only
     checkmate/stalemate/insufficient-material automatic terminals set
     `reviewEligible`. Resignation/timeouts/agreed or claimable draws remain
     unverified. See `docs/DEUTERIUM_RECONSTRUCTION_2026-12-30.md`.
   - **2026-12-30 (later):** completion-gated capture review landed — the
     reconstruction and PGN terminal claim is independently re-proved before
     local Tritium connects, existing coach analysis and the shared cache are
     reused, engine binary/version/search-config provenance and PGN hash are
     stored in versioned review JSON/HTML, and optional profile evidence needs
     explicit consent. The rich full-game review interface remains ahead. See
     `docs/DEUTERIUM_REVIEW_2026-12-30.md`.
   - **2026-12-30 (later):** initial full-game playback landed on the verified
     capture-review page — the complete reconstructed position sequence,
     First/Previous/Play/Next/Last and arrow-key stepping, clickable move
     history with classification markers, critical-position navigation and an
     expandable board. Evaluation graphs, accuracy estimates, opening
     identification and variation exploration remain ahead. See
     `docs/DEUTERIUM_REVIEW_2026-12-30.md`.
   - **2027-01-01:** local-only unified companion/capture/review control
     interface landed (`companion interface [--engine PATH] [--port N]`) wiring companion
     settings, region selection, capture listing/deletion, recognize/reconstruct
     and completion-gated review into one loopback page with strict CSP and
     same-origin/launch-secret API checks; cached reconstructions now re-replay
     current recognized frames and require move/final-board/PGN/evidence
     agreement before review. See `docs/DEUTERIUM_INTERFACE_2027-01-01.md`.
   - **2027-01-01 (follow-up):** review output identity and model-bound cache
     landed — personalized (profile history) and unpersonalized capture reviews
     get separate review IDs/files with prior outputs preserved and no alias in
     filenames; persistent analysis cache requires a confirmed `modelSha256`
     and is bypassed/disabled for unconfirmed models (including the current
     real `connect()` path). See `docs/DEUTERIUM_REVIEW_IDENTITY_2027-01-01.md`.
   - **2027-01-01 (history follow-up):** saved-review history and read-only
     comparison landed in the unified interface (`/api/captures/<id>/reviews`,
     `/reviews/compare?left=&right=`, Compare saved reviews UI) exposing
     cache/personalization/lesson differences without new engine analysis. See
     `docs/DEUTERIUM_REVIEW_HISTORY_2027-01-01.md`.

## Immediate next actions

- Extend the initial post-capture recognizer to real/imported themes and
  mid-game calibration, with explicit uncertainty and measured accuracy on
  licensed screenshots; keep recording separate from analysis and give no
  active-game advice.
- Add reliable external completion evidence for resignation/timeout/draw
  events (or keep those games review-locked) and broaden safe
  automatic-terminal detection.
- Extend the current playback/move-history page into the complete Game Review
  interface on this verified pipeline: evaluation graphs, accuracy estimates,
  opening identification, richer explanations and variation exploration, with
  preserved analysis history/provenance.
- Continue the unified local player model, Insights and training slices without
  changing Tritium search or Tritium Fusion. Validate Tritium builds and
  benchmark performance only when engine code changes.
