# Deuterium 0.3.0

[Open the download page](../../website/deuterium/index.html) locally in a browser.
[Native home screen and verification](../../docs/DEUTERIUM_HOME.md) covers the
Windows attachment utility, release asset and keyboard controls.


An optional post-game coach for Tritium. This prototype uses a statistical learner
model and the existing engine. It runs only when invoked. It adds no core hooks,
background tasks, telemetry, or competitive move selection.

## Run locally

Use Node 22+ and a trusted local Tritium executable with MultiPV. From this folder
on Windows, after building Tritium at the repository root, run

~~~powershell
npm.cmd ci --ignore-scripts
node cli.mjs check --engine ../../Tritium.exe
node cli.mjs review game.pgn --side w --engine ../../Tritium.exe --html lesson.html
~~~

Open the new HTML file locally. Select a piece and destination or choose a legal
move. Try the hint and reveal the suggested line. For a quick example save
`1. f3 e5 2. g4 Qh4# 0-1` as game.pgn. Use --side b for Black.
Supply one completed, authorized standard game with legal SAN and a final result.
Custom starts, unfinished games, games over 600 plies and continuations after
chess.js draw conditions are unsupported. A result marker cannot establish
permission. Never use this tool to assist active competitive play.

To install separately, run `npm.cmd pack` here, then
`npm.cmd install --global ./tritium-deuterium-0.3.0.tgz --ignore-scripts`.
Replace `node cli.mjs` with `deuterium` anywhere. Install a new package the same way.
Run `npm.cmd uninstall --global tritium-deuterium` to remove it.
No engine modifications or public npm publishing are required.

## Desktop companion overlay, capture, recognition, reconstruction and review (Windows)

An opt-in, always-on-top placeholder/custom-asset overlay can record an
explicitly selected screen region for later chess-board recognition:

~~~powershell
deuterium companion enable [--asset PATH] [--monitor N] [--x N --y N] [--opacity 0.2..1.0] [--scale 0.1..4.0] [--capture-interval-ms 250..10000]
deuterium companion select-region
deuterium companion status
deuterium companion run
deuterium companion captures
deuterium companion recognize SESSION_ID [--orientation auto|w|b]
deuterium companion reconstruct SESSION_ID [--pgn NEW.pgn]
deuterium companion review SESSION_ID --engine PATH --side w|b [--depth 6] [--full] [--html NEW.html] [--profile ALIAS --consent]
deuterium companion delete-capture ID --confirm
deuterium companion clear-region
deuterium companion disable
deuterium companion interface [--engine PATH] [--port N]
~~~

The companion is disabled by default. Its settings file is
`~/.deuterium/v1/companion.json` (schema v2; existing v1 settings are migrated
when read). The overlay is always-on-top and has no taskbar button. Left-click
starts capture and another left-click stops it; left-drag moves the overlay;
right-click opens capture and **Exit overlay** controls.
Without an asset it shows a neutral, clearly labelled placeholder; owner-
supplied art can replace it with `--asset`.

`select-region` opens a dimmed drag selector over the physical virtual desktop;
Escape or right-click cancels. Capture begins only on a later explicit click,
shows a red **REC** badge and a `recording` window title, and writes local
PNG samples plus a frame log and manifest under
`~/.deuterium/v1/companion-captures/`. Unchanged samples are logged without
duplicate PNGs. The overlay refuses to overlap the capture rectangle so its
asset/indicator cannot appear in frames. `captures` lists sessions;
`delete-capture` requires `--confirm` and refuses a session while it is still
recording.

`recognize` runs only on a **completed** capture session (it refuses a
`recording` manifest). It detects an axis-aligned 8×8 digital board, learns the
board palette and piece appearance from a first frame that must show the
standard starting position, and writes piece-placement results to the session's
`derived/` directory. It reports placements only: side-to-move, castling and
en-passant rights are not inferred. Automatic orientation uses a
lighter/darker-piece heuristic; pass `--orientation w` (White at bottom) or
`--orientation b` when that is ambiguous. This is not legal-move validation,
game reconstruction, PGN, completion verification or Game Review, and does not
trigger engine analysis. The first recognizer is validated on synthetic boards,
not on real platform captures; see the
[recognition slice record](../../docs/DEUTERIUM_RECOGNITION_2026-12-30.md).

`reconstruct` consumes that cached recognition result for the same completed
session (without re-running recognition). It requires every saved frame to be
recognized and every distinct consecutive placement to be reachable by exactly
one legal move. It writes versioned JSON and PGN under the session's `derived/`
directory. Completion is verified only by an automatic terminal board:
checkmate, stalemate or an insufficient-material dead position. Verified PGNs
carry the real result and are accepted by the existing `review` replay parser;
unverified/unfinished reconstructions use a `*` result, set
`reviewEligible: false`, and remain review-locked. `--pgn NEW.pgn` copies the
PGN and refuses overwrite. Resignation, timeout/flag, agreed draws and claimable
draws are not inferred. Reconstruction does not call Tritium or open Game
Review; see the
[reconstruction slice record](../../docs/DEUTERIUM_RECONSTRUCTION_2026-12-30.md).
Cached reconstructions are re-validated against the current recognized frames
when read: every saved frame must be recognized, duplicates are skipped, and the
replayed moves, final board, frame evidence, PGN and terminal completion must
match the stored record before review can use it.

`review` refuses any game whose reconstruction does not independently prove an
automatic terminal. The CLI checks that gate before connecting the engine. It
then reuses the existing Tritium coach and shared analysis cache when the
engine identity includes a confirmed `modelSha256`; real `connect()` does not
yet expose a runtime-confirmed effective network hash, so persistent cache is
disabled for unverified models (`analysis.cache: "disabled-unverified-model"`)
and every analysis is re-queried. It writes versioned review JSON and HTML
under `derived/`, and records engine name/version, MultiPV limit, binary
SHA-256 when available, `modelSha256`/`configSha256` when confirmed, requested
depth and side, analysis-contract versions, capture/recognizer/reconstructor
identities, completion evidence, PGN and its SHA-256. Review identity also
includes the personalization context (none vs profile history, prior game
count and a digest of the history used, never the profile alias): personalized
and unpersonalized reports get separate files rather than overwriting each
other, with prior files preserved. Re-running the same configuration reuses
cache (when model identity is confirmed) and the same review identity; a
different engine/model identity, depth, side, full setting or profile history
produces a separate review file. `--html NEW.html` copies the page without
overwrite. With both `--profile` and `--consent`, the existing player-evidence
record may be updated. The self-contained page now provides complete-game playback for the
reconstructed sequence: First/Previous/Play/Next/Last controls, arrow-key
stepping, a clickable move list with analysis tags, critical-position
navigation, an expandable board and the existing lesson practice. It still has
no evaluation graph, accuracy estimate, opening identifier, complete variation
explorer or wider unified interface. See the
[review slice record](../../docs/DEUTERIUM_REVIEW_2026-12-30.md) and the
[review identity slice record](../../docs/DEUTERIUM_REVIEW_IDENTITY_2027-01-01.md).

`companion interface [--engine PATH] [--port N]` starts a local-only
(127.0.0.1) unified page wiring companion enable/disable and settings, region
selection/clear, overlay run, capture-session listing with derived status,
explicit-confirm deletion, recognize/reconstruct actions and completion-gated
review (side, depth and optional profile alias plus consent). The trusted local
review engine is supplied only in the CLI launch config (`--engine PATH`), never
in browser request bodies; without it review is refused. API writes require
loopback Host, matching Origin, JSON Content-Type and a per-launch session token
in the `X-Deuterium-Session` header (read from the same-origin page, never put in
URLs or logs). Asset paths must be absolute local files; URLs, UNC/network paths,
relative paths and symbolic links are rejected before file access. Disabling the
companion only changes future launches: an already-running overlay keeps running
until exited from its right-click menu. A stopped recording is not automatically
review-eligible, and a session that is still recording cannot be deleted. Review
re-runs the completion gate at action time, refuses locked games before
connecting any engine, and never uploads data or serves raw capture PNGs. Its
assets use a strict CSP with no external resources. See the
[interface slice record](../../docs/DEUTERIUM_INTERFACE_2027-01-01.md).
Saved reviews for a capture are listed with engine/cache/personalization
metadata and can be compared read-only through the interface (`Compare saved
reviews`) or the local GET endpoints `/api/captures/<id>/reviews` and
`/api/captures/<id>/reviews/compare?left=<reviewId>&right=<reviewId>`, without
running new engine analysis. See the
[review history slice record](../../docs/DEUTERIUM_REVIEW_HISTORY_2027-01-01.md).
Recognition, reconstruction, review and confirmed deletion share a per-session
cross-process lock under the capture root: once a writer holds the lock, a
delete attempted — from the same server, a second server sharing the root, or
`companion delete-capture ID --confirm` — is refused busy (HTTP 409 / non-zero
CLI) with the session intact, and a retry after the in-flight action settles
removes all files. If deletion wins while review is still connecting to the
engine (before it holds the lock), review fails preflight with 409 and zero
searches without recreating files. Lock markers carry a unique owner token and
are fail-closed: an abandoned marker left by a crashed process is never removed
automatically (the error names the marker path for manual cleanup only after
confirming all users of that session have stopped), and releasing a holder
never deletes a successor's marker. Saved review links whose reconstruction is missing,
invalid or changed are labelled historical in the interface rather than
presented as current verified evidence.

Capture, recognition and reconstruction do not run an engine and use no network.
`companion review` is the explicit, completion-gated exception: it launches
local trusted Tritium only after the terminal gate. These slices still do not
provide move-explanation modes, insights, puzzles/lessons/training or the
complete Game Review interface.
There is no automatic start at login. See
[desktop/README.md](desktop/README.md) for exact file formats, build steps,
validation and limits. Final pet appearance and animation remain under the
owner's control.

## Tactical practice and spaced review

No engine or PGN is required to open the practice bank. Generate a standalone
page with all 30 positions and no progress tracking.

~~~powershell
deuterium drill --full --html tactics.html
~~~

For adaptive practice, use the same consenting player's alias as in game
reviews. A new alias also works. The browser runs offline. Try a legal move
before using a hint. The board previews the position after your move.
A revealed defence is one possible escape. Other safe moves also score.

~~~powershell
deuterium drill --profile learner1 --consent --html today.html
# Open today.html and download results once after the session.
deuterium record deuterium-results.json --profile learner1 --consent
deuterium progress --profile learner1
~~~

Use the downloaded file path. Record on the same UTC day before changing
the profile. A partial session can be recorded. Generate another page with
a new filename for remaining positions. Files from an older snapshot are
rejected. If nothing is due the command prints the next UTC date instead.

The scheduler selects at most three recorded exercises per UTC day. It
prioritizes overdue positions while reserving room for unseen items. Recent
practice misses and game evidence for finishing or defending against mate
in one affect topic priority. A first unassisted solution schedules review
after 3 days, then 7, 14 and 30 days for consecutive successes. A miss or
assisted attempt restarts at one day. Hints and reveals before the first
move count as help. Subsequent guesses cannot replace that first attempt.
These intervals are provisional. Full untracked practice remains available.

Progress separates first recorded encounters (fresh) from delayed retries
(repeat). The offline page contains answers and can be reopened. Treat this
as self-reported practice. Exposure outside the recorded session, including
through full practice, is unknown. These counts do not establish retention,
transfer or playing strength. Game-review evidence stays separate.

## Privacy and control

Default reviews keep no profile. With the player's permission, add both
`--profile learner1 --consent` to review. Omit both to disable all profile access.
Use one alias per learner and one writer at a time. The directory
`~/.deuterium/v1` contains private, unencrypted local files. Each entry stores
a digest of side and move sequence plus per-topic evidence. Opt-in exercise
history stores position identifiers, UTC day and first-attempt outcome only.
The saved page and results carry a session digest. The results contain
first moves and hint use until you delete the file. No browser data is
uploaded or automatically synced. Treat both files as private. A digest can be
matched to a known game. Treat it as private. Avoid shared or synced folders.

~~~powershell
deuterium inspect --profile learner1
deuterium export --profile learner1 > private-backup.json
deuterium delete --profile learner1 --confirm
~~~

Deletion resets learning. Uninstalling leaves profiles intact. Explicit reports,
console output, backups and source PGNs can reveal moves and must be managed
separately. HTML creation refuses overwrites. A failed HTML write can follow a
successful profile update. Replaying that game skips duplicate evidence.
If a crash leaves a lock, verify no writer is active before removing that alias's
.lock file. Invalid profiles fail closed.

Companion captures are also private, unencrypted local files. Raw screen PNGs
can reveal more than a chessboard; keep the selected rectangle tight and use
`companion captures` / `companion delete-capture ID --confirm` to inspect and
remove them. Recording never uploads frames, reads an engine or contributes to
global training. Uninstalling the plugin leaves captures intact; delete them
separately. See [desktop/README.md](desktop/README.md).

Recognition and reconstruction add derived files under each session's
`derived/` directory: piece placements, inferred legal moves, PGN and completion
evidence. They are local, unencrypted personal data and are removed with the
capture session. A PGN copied elsewhere with `companion reconstruct --pgn` is a
separate file that must be managed or deleted by the user. None of these files
is uploaded to Tritium training, Fusion or an external service by this code.

Capture review reports and HTML also stay under the session's `derived/`
directory and contain engine lines, PGN, move positions and provenance. They are
private local files and are removed with the capture session. Sharing or
copying the HTML/JSON exposes game moves and engine assessments. Profile
evidence is written only when both `--profile` and `--consent` are supplied;
engine analysis caches are local and contain UCI outputs, not raw screenshots.

## Interface and limits

Review prints JSON schema 1 with engine, starting depth, side, coverage counts,
ranked lessons and optional reinforcement. Reports also include `engineIdentity`
(name, version, MultiPV limit, executable SHA-256, and `modelSha256`/`configSha256`
when confirmed); capture reviews add a `reviewId`, capture/recognition/reconstruction
provenance, completion evidence, `analysis.cache` (`shared-local`,
`disabled-unverified-model` or `disabled`) and `analysis.personalization`
(`mode`, `historyGames`, `historySha256`). For ordinary PGN reviews,
`--full` includes all assessed records. Capture reviews always include them
(`analysis.decisionRecords: true`) so their pages can mark every assessed move;
`--full` still expands the lesson summary and unshortened lines there. The HTML
strips the top-level records from embedded browser data and embeds the derived
`captureGame` positions and marks instead. Depth defaults to 6 and accepts 4
through 10. All legal root moves are searched together after ucinewgame with
actual move history.
Scores are mover-relative UCI cp. Both adjacent depths must prefer the same
move by at least 100 cp for a score-based lesson. Loss differences above 150 cp
trigger one deeper check up to depth 10. Unsupported or unstable comparisons
are withheld. Scores below 50 cp loss at both depths count as close choices.
These thresholds are provisional. Consecutive depths share a search and cannot
provide independent verification.

The engine adapter checks the requested depth, exact scores, final bestmove and
legality of compared lines. Mate scores never enter cp arithmetic. Immediate
mates and escapes are checked separately by legal reply enumeration. Escapes
only establish one-move safety. Longer mating studies require the same signed
mate distance at both depths and a legal line ending in checkmate at that
distance. One line does not prove every defence fails. A longer winning mate
counts as a success. These studies do not train the mate-in-one risk estimate.
Matching played continuations are recorded as
observations without inferring intent. The child has a 15 second request timeout.
A broken engine or an illegal variation fails the review before profile update.

The model uses one fractional observation per assessed game per topic with
Beta(1,1) smoothing. Opening covers the first 20 plies, endgame at most 12 pieces,
and middlegame the remainder. Finishing tracks missed mates in one. Defence tracks
games containing an avoidable mate in one. Three flagged games among the last
eight observations raise lesson priority and unlock more detailed guidance.
Five or more observations with estimated risk below .20 reduce assistance.
The current game's digest is excluded from its own prior. Spread is a model
summary, not a calibrated confidence interval. These heuristics require testing
on unseen players. They cannot estimate Elo or diagnose a person's thought process.

## Verification

~~~powershell
$env:TRITIUM = '../../Tritium.exe'
node --test test.mjs
node benchmark.mjs ../../Tritium.exe
~~~

On the eight archived paired games in BENCHMARKS/nnue_head/match.json,
both colours at depth 6 gave 1,158 decisions, 1,043 close choices, 102 uncertain,
8 forced and 5 review flags. One position needed deeper analysis. Game one,
ply 94, shifted from losses of 575 and 101 cp to 83 and 43 cp and was withheld.
One Windows run took 29.34 seconds of analysis including IPC, excluding PGN
replay and engine startup. Node 24.15.0, AVX2, one engine at a time.
Tritium executable SHA256 6e633c1955c57e68f6a19d2e332330069a8d0bfbab1122f3a6aa9c67b8a418c1.
These are functional checks on engine games. No human-learning benefit,
coach agreement, or generalization has been measured. Neural human prediction,
live practice play, validated retention tests and multi-teacher checks remain open.

Version 0.3.0 tests include legal enumeration on all 30 positions, a
60-day simulated schedule, invalid and stale result rejection and profile
deletion. Edge smoke tests exercised all 30 reveals and resets, plus
a three-position download and import with one pass, one miss and one assisted
attempt. This verifies the mechanics only.

## Web-sourced drills (0.3.0)

18 of the 30 positions come from the Lichess puzzle database (CC0,
https://database.lichess.org/#puzzles), filtered to the mateIn1 + oneMove themes and
rating <= 1200. tools/deuterium_web_import.mjs range-fetches the first 6 MB of the
zstd-compressed CSV, applies the opponent's setup move, checks that the player's next
move is checkmate and that at least one wrong legal move exists, then writes
plugins/deuterium/web-positions.mjs (id web-<puzzleId>, plus source/license/rating
fields). 12 are finish drills; 6 are defend drills derived by flipping the side to move
(must not be in check; at least one move must stop mate in 1). The original 12 stay
unchanged as corePositions; positions is the union.
Hints name the Lichess puzzle id and rating.
