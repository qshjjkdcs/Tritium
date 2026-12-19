# Time allocation pilot • 50 colour-reversed pairs

**Keep the incumbent.** The candidate scored 48.5/100 (4 wins, 89 draws,
7 losses) for a direct estimate of **−10.43 Elo**, paired 95% percentile
interval **[−31.35, +10.43]**. This interval spans zero. The pilot does
not establish an improvement or a regression. No production change.
The earlier 30 ms Stockfish and baseline200 games were excluded.

## Registered comparison

The [registration](registration.json) was published at cc73a146 before
game one and mirrored in issue #49. Preflight corrected accidentally
reversed binary digest labels in b275c19 before launching any games.
Campaign SHA-256 63b903842ba5a4d9144dc0bdafd776ee9537a995e3d63a96532f08db7e80c7cf.
Both arms used f10b3f7 with the isolated build recipe and controller at
c0afe03. The source tree of the playing engine was unchanged in Git.

The challenger raised the optimum-time scaling cap in TimeMan from
0.025 to 0.032. This trades more search early in the game for less reserve
later. No changes to maximum time, networks or evaluation. The instrumented
builds both sample final node count and peak process working set immediately
before bestmove. A separate clocked preflight position after d4 Nf6 c4 e6
Nf3 b6 e3 Bb7 produced Bd3 from old and Nc3 from new. Timed choices vary
with scheduling. This observation demonstrates divergence in that run
only. It is not an independent strength result.

The [50 openings](openings.json) came from the
[CC0 Lichess opening catalogue](https://github.com/lichess-org/chess-openings/tree/48a8c0e733facfdc9a3723fe882e51ec28014074).
Take rows in SHA-256 order of 1927 plus a colon and the source TSV row.
Keep 6–14 plies, unique ECO, unique name before the first colon and unique
board/turn/castling/EP. Screen on old at depth 8 within ±45 reported UCI
cp. Distinct catalogue labels can share move prefixes or related structures.
This proxy does not guarantee statistical independence. The screen may
also favour old. Retire these openings from confirmatory use.

Single host, one game at a time, fresh processes, 10 s + 100 ms after
each legal move. No move limit or score adjudication. All 50 pairs finished
without controller restarts. All 100 PGNs replayed. An additional PGN-first
pass reconstructed every clock, compared the legal move list with the
telemetry and counted repetitions from the first four FEN fields. Both
passes use chess.js, independent of Tritium's move generator.

## Results

| Metric | Old | New |
|---|---:|---:|
| Wins / draws / losses | 7 / 89 / 4 | 4 / 89 / 7 |
| Timed moves | 5,584 | 5,585 |
| Sum of charged time (s) | 1,468.608 | 1,509.039 |
| Mean / longest move (ms) | 263.00 / 3,313.025 | 270.19 / 4,091.534 |
| Nodes | 1,822,057,811 | 1,838,586,691 |
| Peak working set (MiB) | 166.594 | 166.625 |
| Flags / illegal moves / crashes / missing stats | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 |

Of 100 games, 84 ended by repetition, 11 by checkmate, 3 by insufficient
material and 2 by the fifty-move rule. Time covers position dispatch to
bestmove receipt including IPC. UCI reports whole milliseconds, with
microseconds retained by the controller. Working set is the largest
reported per-process high-water mark through bestmove, excluding teardown.

| Challenger points per pair | 0 | 0.5 | 1 | 1.5 | 2 |
|---|---:|---:|---:|---:|---:|
| Pairs | 0 | 6 | 41 | 3 | 0 |

The 10,000 whole-pair resamples (seed 1927) give score quantiles of
0.455 and 0.515 before transformation. Per-pair mean-score SD was 0.10607.
The [planning formula](../PAIRED_ELO.md) gives the minimum 1,000 fresh
pairs for a separate +10 Elo study. Pilot variance is uncertain. There
is no positive evidence here to justify spending that budget on this cap.
The high repetition rate warrants separate study without rescoring these
games or changing adjudication post hoc.

## Reproduce

For exact result verification from the repository root at the results
commit, use Node 24.15.0 and the lockfile. No engines or new games needed.

    npm ci --prefix tools --ignore-scripts
    node --test tests/paired_clock.test.mjs tests/pilot_replay.test.mjs
    node tools/paired_score.mjs BENCHMARKS/clock_pilot BENCHMARKS/clock_pilot/logs

Compare the JSON to [summary.json](summary.json). The [logs](logs) contain
one JSON and PGN per pair. The replay rejects missing or mismatched pairs,
changed colours, illegal results, incorrect clock flags and PGN mismatches.
The exact original inputs and executable digests are in registration.json.

For a fresh timing replication use a clean Windows worktree at cc73a146,
PowerShell, Node 24.15.0, MinGW-w64 GCC 16.2.0 r3 with mingw32-make on
PATH and the pinned net87perm.bin in the root. Start from a parent process
with affinity mask 0xffffff on the registered machine. Use unused build
and output directories. These commands rebuild the two instruments.

    npm ci --prefix tools --ignore-scripts
    node tools/pilot_build.mjs ../pilotbins
    Get-FileHash ../pilotbins/old/Tritium.exe,../pilotbins/new/Tritium.exe,net87perm.bin
    node tools/paired_clock.mjs BENCHMARKS/clock_pilot ../pilotbins ../pilotresults
    node tools/paired_score.mjs BENCHMARKS/clock_pilot ../pilotresults

Use the frozen book. To audit its derivation run node tools/pilot_openings.mjs
with the pinned catalogue checkout path followed by ../pilotbins/old/Tritium.exe.
The launcher rejects changed book or binary hashes. If compiler or build
environment changes a digest, register a new replication separately. Do not
edit the original registration. Wall-clock play is inherently variable.
The harness expects the pilot telemetry extension. A failed handshake or
missing telemetry suspends the run for investigation. Keep partial files,
correct the controller fault and resume with the same command to replay
completed pairs and repeat the interrupted pair from scratch.
