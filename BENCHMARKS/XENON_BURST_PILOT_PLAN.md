# Xenon burst vs Normal — pilot plan (pre-registration draft, 2026-12-21)

Status: NOT RUN YET. This file records the design before any games.

## Question
Does the first Xenon performance burst (search-instability time extension,
Xenon Boost 1.5x optimum-time threshold; Maximum 2x) beat standard Tritium
under equal hardware and clock conditions?

## Arms
- old = same binary, `tritium-settings.txt` `xenonmode=Normal`, no Xenon marker.
- new = same binary, `tritium-plugin-xenon.txt` = attached,
  `tritium-settings.txt` `xenonmode=Boost`.
Only the Xenon mode/attachment differs. Threads 1, Hash 64, MultiPV 1.

## Method
- tools/paired_clock.mjs (real clock only; the burst is inactive under movetime).
- 50 colour-reversed pairs from BENCHMARKS/clock_pilot/openings.json,
  time control 10+0.1, Move Overhead 10, max 400 plies, same referee.
- Registration: a new directory with copied openings.json and a fresh
  registration.json whose `old`/`new` binary hashes match the two arm exes
  (setup/harness to be prepared in the next round; do not modify the frozen
  clock_pilot registration).
- Report win/draw/loss, score, paired 95% interval; no claim if interval spans 0.
- One candidate change only; no other search/eval edits during the run.

## Expected log
- Each pair JSON+PGN produced by paired_clock; aggregate by tools/paired_score.mjs.

## Caveat
The burst fires only when searchStability <= 1 (best move recently unstable).
The startpos sanity check (docs/XENON_PHASE1_STATUS.md) showed no burst there.

## Attempt 1 (2026-12-21 ~12:4x) — blocked on instrumented telemetry

- Prepared BENCHMARKS/xenon_burst_pilot (openings.json copy + registration.json with both arm hashes = A3BE73C1...).
- Ran tools/paired_clock.mjs with arm copies (old = Normal, new = Boost+attached via tritium-settings.txt and tritium-plugin-xenon.txt).
- It stopped immediately: 'missing instrumented engine telemetry' — paired_clock expects the engine to print 'info string pilot <nodes> <peak>' after each search (instrumented build recipe from clock pilot PR #75).
- Next: add the telemetry instrumentation (GetProcessMemoryInfo peak working set + final node count) and rebuild both arms, then rerun. No games played, no result.
