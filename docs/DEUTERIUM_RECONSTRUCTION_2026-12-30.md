# Deuterium — legal reconstruction, PGN and completion verification (2026-12-30)

Status: first conservative reconstruction slice implemented. It consumes a
completed capture's cached recognition result, requires every saved frame to be
recognized, infers exactly one legal move between distinct successive
placements, writes versioned JSON and PGN under the session, and marks a game
review-eligible only when the reconstructed final board is an automatic
terminal: checkmate, stalemate, or chess.js's insufficient-material dead
positions.

It does **not** invoke Tritium analysis, open Game Review, provide advice, or
infer resignations, time losses, agreed draws or claimable draws. No engine or
Fusion source changed.

This is the fourth slice under the 2026-12-30 Deuterium directive, after overlay,
capture and post-capture recognition.

Follow-up: the completion-gated capture-review integration later landed and is
recorded in `docs/DEUTERIUM_REVIEW_2026-12-30.md`. It validates these
reconstruction results and independently re-proves the terminal before running
local Tritium analysis. The 44-test count below describes the suite at this
slice; later review and full-game playback tests bring it to 50 tests.

## What landed

Under `plugins/deuterium`:

- `recognition.mjs` now also exports `readRecognitionResult`:
  - verifies the session is complete;
  - validates the cached recognition file's recognizer/schema identity;
  - checks that its frame list exactly matches the capture frame-log evidence
    (file, sample, offset);
  - refuses an absent or stale result rather than re-running recognition
    silently.
- `reconstruction.mjs`:
  - starts from the standard initial position and infers side-to-move, castling
    and en-passant rights through legal move replay from that initial position;
  - requires every saved recognition frame to have status `recognized`; any
    uncertain frame blocks reconstruction;
  - skips consecutive duplicate placements (stable frames after UI changes
    outside the board) while counting them;
  - for every distinct transition enumerates all legal moves and requires
    **exactly one** move to reproduce the next recognized placement; zero or
    multiple matches fail closed;
  - records each move's SAN, UCI, colour, frame, sample and offset;
  - verifies the final replayed placement equals the last recognized placement;
  - classifies completion by checkmate/stalemate/insufficient-material only;
  - writes `derived/reconstruction-deuterium-reconstructor-v1.json` and
    `derived/reconstruction-deuterium-reconstructor-v1.pgn` atomically;
  - returns `outputPath` and `pgnPath` for the CLI/UI while keeping its stored
    JSON free of local absolute paths.
- `cli.mjs` adds `deuterium companion reconstruct SESSION_ID [--pgn NEW.pgn]`.
  The optional export refuses to overwrite an existing file (`wx`). `--pgn` is
  a copy; the derived artifacts remain under the session and are removed with it.
- `package.json` includes `reconstruction.mjs` in packed files. No dependency was
  added beyond the existing chess.js.
- Tests now cover reconstruction; see below.

## Contract

### Input and eligibility

Recognition must have been run first for the same completed session. Reconstruction
does not re-run it. The capture manifest must be `complete`, and every saved
recognition frame must be `recognized`. A single `uncertain` frame is enough to
block legal reconstruction; the CLI fails instead of skipping uncertainty or
inventing the missing move.

The first recognized placement must be the standard initial position. From
there the replayer tries each legal move in the current position and compares
the resulting piece placement with the next recognized placement. A transition
is accepted only when exactly one legal move matches. This naturally handles
castling, captures, en passant and promotion through chess.js's legal move
generation/history. Two or more matches, a missing move, a skipped ply, a board
flip or a malformed placement all fail closed.

Consecutive frames with identical placement (for example, a frame saved because
an outside-board UI element changed) are counted as skipped duplicate states.

### Completion gate

Only these terminal conditions set `completion.verified: true`:

| Final automatic terminal | Result |
| --- | --- |
| checkmate | `1-0` if Black is checkmated; `0-1` if White is checkmated |
| stalemate | `1/2-1/2` |
| insufficient material as reported by chess.js | `1/2-1/2` |

`completion.reason` is `checkmate`, `stalemate` or `insufficient-material`.
Anything else is `no-proven-terminal` with result `null` and evidence `null`.

**Deliberately not inferred from the board:** resignation, flag/timeout, agreed
draws, threefold-repetition claims, fifty-move claims, fivefold/75-move rules not
exposed by this chess.js version, abandonment, adjudication and any
platform-specific result banner. Those require separate reliable event evidence
in a later slice. A legal nonterminal sequence is still output as a reconstruction
with a `*` PGN and `reviewEligible: false`.

`reviewEligible` is true only when completion is verified. The existing review
replay gate (`coach.replay`) accepts the verified capture PGNs and rejects an
unfinished `*` PGN. Reconstruction itself does not invoke that review or any
engine; this is a gate and interoperability point, not integrated Game Review.

### PGN and JSON

PGN headers use `Event "Deuterium reconstructed game"`, `Site "Local capture"`,
the capture start date in UTC (`YYYY.MM.DD`), `Round "-"`, unknown player names
`White "?"` / `Black "?"`, and `Result` set to the verified result or `*`. The
game starts from the standard initial position (no `SetUp`/`FEN` headers). The
movetext is generated from chess.js after legal replay.

The JSON result includes:

- `schema: "deuterium-reconstruction-v1"`, recognizer/reconstructor identity and
  timestamp;
- source capture and recognition identities;
- `status: "verified-complete"` or `"reconstructed-unverified"`;
- `game.moves` with SAN/UCI/from/to/colour/optional promotion/flags and source
  frame/sample/offset; `plyCount`; final placement, inferred full FEN and
  side-to-move;
- frame counts including duplicate states skipped;
- `completion.verified`, reason, result, automatic-terminal evidence and policy;
- `reviewEligible`;
- `pgn` text.

`game.finalFen` contains side-to-move, castling/en-passant state and move clocks
**inferred from legal replay**, not read from pixels. The output is not created
by an engine and contains no evaluation.

## Fair play and privacy

- Reconstruction is local, deterministic, and requires no network or engine.
- A capture must be stopped and fully recognized; no uncertain frame is silently
  skipped. The native overlay never runs reconstruction.
- It provides game record structure, not evaluations, move recommendations,
  tactical alerts or automated moves.
- Only automatic-terminal games are review-eligible. Unverified games produce a
  PGN with `*`, which the existing review gate refuses; no Game Review is opened
  automatically.
- Raw captures and derived recognition/reconstruction are per-user, unencrypted
  files. Deleting a capture session removes its derived files and exported copy
  unless the user separately copied the PGN elsewhere. `reconstruct --pgn`
  refuses overwrite.
- Unknown player names are emitted as `?` rather than guessed.

## Validation performed

- **Automated suite:** `node --test test.mjs` from `plugins/deuterium` — **44
  tests, 42 passed, 2 pre-existing environment skips**.
  Reconstruction tests cover:
  - Fool's mate from the standard start, including a duplicate final frame:
    4 plies, checkmate, `0-1`, exact final FEN, `reviewEligible: true`, PGN
    written and accepted by `coach.replay`;
  - a known 19-ply stalemate line: stalemate, `1/2-1/2`, PGN accepted by the
    existing replay gate;
  - unfinished 1. e4 e5: `reconstructed-unverified`, result `null`,
    `reviewEligible: false`, PGN result `*` and rejected by the existing review
    parser;
  - refusal of a missing recognition result, recording session, uncertain
    recognized frames, and a deliberately skipped-ply transition;
  - CLI `reconstruct --pgn` copy, overwrite refusal and absence of a newly
    created `companion.json`.
- **Manual branch probe (not committed as fixture):** the public "Chess Bloodshed"
  bare-kings line attributed to G. Ponzetto, reproduced in a
  [Chess Meta revision](https://chess.meta.stackexchange.com/revisions/50f44abe-a23d-41ff-aabe-853bf9ed3cc3/view-source),
  was verified with chess.js and run once through the full synthetic board
  renderer → recognition → reconstruction path. It produced 33 plies, final
  `8/4k3/8/8/8/8/5K2/8 b - - 0 17`, reason `insufficient-material`, result
  `1/2-1/2`, `reviewEligible: true`, and the PGN was accepted by the existing
  replay gate. The external record was not added to the repository.
- No real chess-platform capture was used. Recognition and reconstruction remain
  synthetic-fixture validations.

## Honest limits

- Reconstruction's correctness is bounded by recognition. If a false-positive
  placement happens to be reachable by a legal move, reconstruction cannot know
  it was a visual error.
- Every saved frame must be recognized. Animations, drag ghosts, highlights or
  result overlays that make any square uncertain block reconstruction rather
  than being skipped.
- Only one exact legal ply between distinct recognized frames is accepted. A
  missed capture interval (two plies between recognized frames), a dropped frame,
  an ambiguous transition or a board move/flip mid-session fails.
- Automatic completion evidence is limited to checkmate, stalemate and
  chess.js-approved insufficient-material cases. Resignation, timeout and other
  platform endings are common and remain unverified; no automatic review for
  those games yet.
- The PGN is a reconstructed game record, not proof against recognition error.
  The existing review engine analysis is not automatically run and the unified
  Game Review interface is still future work.
- No recognition accuracy, reconstruction accuracy across real themes, or
  computational-performance claim is made. The tests are synthetic and use the
  existing chess.js package.

## Next actions

1. Add reliable external completion evidence for resignations, timeouts and
   draw events, or keep those games review-locked.
2. Integrate verified reconstructed PGNs into the existing analysis
   contract/cache and Game Review only through the completion gate, with
   provenance and historical-reanalysis support.
3. Improve recognition coverage/accuracy on real licensed screenshots, then
   reconstruct multi-ply gaps only when evidence proves them; never guess moves.
4. Build the unified Deuterium interface, move explanations, insights, shared
   player model and training modules on the verified pipeline.
