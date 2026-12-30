# Deuterium — conservative post-capture board and piece recognition (2026-12-30)

Status: first local recognizer implemented and tested on synthetic fixtures.
It runs only after a capture session is complete. It emits piece placement with
explicit abstention on uncertain squares. It does **not** infer side-to-move,
castling or en-passant rights, validate legal moves, reconstruct a game,
generate PGN, verify completion, unlock Game Review, call Tritium or give
advice.

This is the third slice under the 2026-12-30 Deuterium directive, after the
overlay and authorised capture slices. No Tritium or Tritium Fusion source
changed.

Follow-up: the legal reconstruction, PGN and completion-gate slice later
landed and is recorded in `docs/DEUTERIUM_RECONSTRUCTION_2026-12-30.md`. It
consumes this recognition output only when every saved frame is recognized.
The 39-test count below describes the suite at this slice; the later
reconstruction tests bring the suite to 44 tests, and completion-gated capture
review plus full-game playback tests bring it to 50.

## What landed

Under `plugins/deuterium`:

- `png.mjs`: dependency-free PNG reader/writer used by recognition. The reader
  is strict: 8-bit, non-interlaced grayscale/RGB/grayscale+alpha/RGBA only;
  CRC-checked chunks; bounded dimensions/pixel count; rejects trailing data,
  palette/indexed images and unsupported variants instead of guessing. It
  handles all five scanline filters.
- `recognition.mjs`:
  - axis-aligned 8×8 board detection from periodic edge profiles plus alternating
    square-colour validation; candidate square sizes use local edge-periodicity
    maxima and colour consistency gates;
  - initial-frame calibration that estimates the two square backgrounds and
    verifies the standard 32-piece home-rank layout, empty middle four ranks,
    and orientation;
  - extraction of 32 piece instances from the first frame into an in-memory
    template set, including background-removal masks and hole filling;
  - template matching for changed squares, including composites over both square
    parities, with unchanged-square reuse between frames;
  - explicit uncertainty records and a strict rule: a frame receives a
    `placement` only when all 64 squares pass the error and separation
    thresholds; otherwise `status: "uncertain"` and `placement: null`;
  - versioned, atomic derived output inside the capture session at
    `<session>/derived/recognition-deuterium-recognizer-v1.json`.
- `cli.mjs`: `deuterium companion recognize SESSION_ID [--orientation auto|w|b]`.
  It requires a `complete` capture manifest and refuses a `recording` one.
  Recognition does not require or create companion settings.
- `test.mjs`: PNG safety, board geometry, positive multi-frame recognition,
  abstention/recovery, incomplete and non-initial refusals, malformed-evidence
  rejection and CLI integration tests.
- `test-board-renderer.mjs` (test-only, not in the packed runtime files): a
  deterministic synthetic board renderer with original shapes, multiple
  palettes, both orientations and configurable margins/grid lines. It neither
  copies nor depends on third-party chess art.
- `package.json` now includes `png.mjs` and `recognition.mjs` in packed files.
  No npm dependency was added.

## Recognition contract

The recognizer intentionally supports one bounded class of input:

- an axis-aligned, square, standard 2D digital board made of alternating solid
  square backgrounds;
- square sizes in integer pixels (minimum 24 px, so the board is at least
  192×192 px);
- a first saved frame showing the standard starting position, with the usual
  32 pieces on ranks 1, 2, 7 and 8 and ranks 3–6 empty;
- the board geometry fixed for the session (no board resize, move or 180-degree
  flip between saved frames);
- piece appearance established from the first frame; heavily transparent/hollow
  or heavily texture-distorted art may fail calibration or abstain.

The first saved frame is checked before any recognition is accepted. A session
that began after moves or with a nonstandard setup is refused rather than
silently mislabelled. This is a deliberate first-slice limit: capture should
begin at the start of the game.

### Board detection

Edge profiles are formed from colour differences between adjacent pixels. A
periodic-score search over candidate square sizes proposes grids; each grid
offset is scored by edge alignment. A candidate is accepted only if square
corner patches show two colour clusters that alternate by parity across the
8×8 grid. Geometry preference uses colour consistency with edge alignment as a
near-tie breaker. The returned geometry is in decoded capture-image pixels;
screen geometry is derived by adding the capture region origin.

### Calibration and classification

The first frame supplies:

- two square-background colours (median by parity over the empty middle ranks);
- the initial placement;
- an orientation, inferred from the relative foreground luminance of the upper
  and lower home ranks, or supplied explicitly with `--orientation w|b`;
- 32 labelled piece templates; each has a foreground mask derived from its
  square background, with enclosed holes filled. No font, network or external
  piece set is involved.

For each later frame, only cells whose pixels changed are reclassified. A
template is composited over the target square's parity background and compared
by mean absolute RGB error. Empty squares are an explicit hypothesis. A square
is accepted only if the best class error is at most `0.075` (normalised per
channel) and the gap to the second-best class is at least `0.012`. These are
heuristic match thresholds, not calibrated probabilities. Failures record the
best/second hypotheses, errors, margin and a reason.

Each result frame carries the source frame name, sample number, offset, status,
optional placement and uncertainty list. Per-frame metrics are the worst square
error and smallest class margin in that frame. The top-level object records
recognizer identity, schema, source capture metadata, calibration geometry,
orientation provenance, palette and summary counts. It is **not** a full FEN:
`summary.sideToMove` is null and no castling/en-passant field is invented.

## Commands and data flow

```powershell
# Capture must already be stopped. select-region/run are documented in desktop/README.md.
node cli.mjs companion captures
node cli.mjs companion recognize SESSION_ID
node cli.mjs companion recognize SESSION_ID --orientation w   # White at bottom
node cli.mjs companion recognize SESSION_ID --orientation b   # Black at bottom
node cli.mjs companion delete-capture SESSION_ID --confirm
```

`companion recognize` prints the result JSON (including the local `outputPath`).
The stored derived file omits `outputPath`. Raw capture frames, the frame log
and `session.json` are not modified. Re-running the same recognizer version
replaces its own derived file; deleting the capture session removes capture
frames and derived recognition together.

`auto` orientation is inferred only when lighter/darker piece luminance clearly
separates the two home halves. A blue/tan or otherwise similar-luminance piece
set produces an explicit error; the user must pass `w` or `b`. No hidden
fallback or random guess is used.

## Privacy and fair play

- Recognition is local and deterministic; it has no network access and does
  not read engine files or search code.
- It only runs on a capture manifest whose status is `complete`; an active
  `recording` session is refused. The native overlay never invokes recognition
  and never displays a board, evaluation or recommendation.
- It reports board placement, not an evaluation, best move, tactical alert or
  strategic advice. It does not execute moves.
- It does not unlock Game Review. Match thresholds, piece placement without
  rights, and the absence of legal/completion validation all keep review
  gated.
- Captures and derived recognition files are private, unencrypted per-user
  files. Deleting the capture session removes them. `companion recognize` does
  not create `companion.json`; it does not need the companion to be enabled.
- Use the pipeline only where recording is permitted. When recording is
  prohibited, PGN import is still the intended alternative; PGN import/review
  completion remains future work.

## Validation performed

- **Automated suite:** `node --test test.mjs` from `plugins/deuterium` — **39
  tests, 37 passed, 2 pre-existing environment skips**.
  The recognition tests cover:
  - PNG round-trips through filters 0–4 and rejection of bad signature,
    truncated data, trailing bytes and CRC corruption;
  - a board-geometry matrix across themes, styles, orientations, sizes,
    asymmetric/full-frame margins and grid/no-grid rendering;
  - three synthetic sessions across both orientations, three piece styles,
    castling, captures and both sides promoting to a queen, with every frame
    placement matching chess.js;
  - withholding a frame with an obstructed/incorrect square and later
    recognition of the recovered frame;
  - refusal of a recording session, a non-initial first frame, ambiguous
    automatic orientation, a missing frame file and corrupt PNG evidence;
  - CLI `recognize` writes versioned derived evidence and creates no companion
    settings file;
  - native PNG frames from the capture helper decode through `png.mjs`.
- **Development geometry sweeps:** 162 synthetic combinations of three themes,
  three piece styles, both orientations, square sizes 32/40/56 and three
  margin/grid configurations, plus 72 combinations of no-grid/asymmetric
  margins; all returned exact expected geometry after the final selection rule.
  These are synthetic checks, not real-platform measurements.
- **Development recognition sweeps:** castling and promotion sequences across
  classic/alternate/colored styles and both orientations produced exact
  placements; a solid yellow obstruction produced `uncertain` with
  `placement: null` and recovered on the next clear frame.
- **Real capture-to-recognition integration check:** a second Deuterium overlay
  displayed the synthetic 576×576 starting-position board, and the companion
  captured it from the desktop (one changed frame, seven samples). Recognition
  found the 56 px board at image (64,64), mapped its screen origin to (864,464)
  for capture region origin (800,400), inferred White at bottom, reproduced the
  initial placement exactly and wrote the versioned derived file. This used a
  synthetic board shown through the real overlay/capture path, not a chess
  platform.
- **No engine work:** no Tritium search/evaluation source changed and no engine
  benchmark or strength claim was produced for this slice.

## Honest limits and unresolved risks

- No real chess-platform capture was used in this validation. The boards
  are synthetic fixtures rendered by our test-only renderer. Cross-platform,
  cross-theme and cross-resolution accuracy are unmeasured.
- The recognizer assumes the first saved frame is the standard starting
  position. Recording that starts mid-game cannot be calibrated yet.
- Piece templates are calibrated from the opening frame's exact appearance and
  assume that appearance stays stable. Theme changes, animations, drag
  ghosts, arrows, selection highlights, coordinate labels inside squares,
  animated backgrounds, piece transparency or nonstandard sets can produce
  abstentions or false classes.
- Detection needs an axis-aligned square board with integer-pixel square size
  and two-colour alternating squares; perspective distortion,
  fractional-square grids and overlay-heavy layouts are unsupported.
- `--orientation auto` needs a sufficient luminance difference between the
  two piece colours. It is a heuristic, not a semantic understanding of piece
  sets. Explicit orientation is required when it abstains.
- No legal-move validation, game reconstruction, PGN, completion verification,
  review or player-model update is implemented. The recognizer must not be
  described as producing a verified complete game.
- Only changed-square caching and local file reads are optimised; no real-world
  performance benchmark has been claimed.

## Next actions

1. Extend recognition to real/imported themes and mid-game calibration, with an
   explicit uncertainty/abstain policy and a measured accuracy report on
   licensed screenshots.
2. Add legal-move validation and game reconstruction from ordered recognized
   frames; reject or repair only with evidence and never fabricate moves.
3. Generate PGN with recognizer/version provenance and implement reliable game
   completion verification.
4. Connect only verified completed games to the shared Deuterium analysis
   contract/cache and Game Review; then extend explanations, insights, player
   model, puzzles and training from the verified pipeline.
