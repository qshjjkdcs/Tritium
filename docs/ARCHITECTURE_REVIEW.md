# Independent review log

## 2026-12-19 | #7 | develop through 6f33e2d

First check covered the closed architecture PR #1, baseline import, identity changes,
CI and castling mask correction. The imported src tree at 71b4afd matches
Obsidian v16.0 at 2838ce52. No open astra-review escalation preceded #7.

Confirmed a crash on ebdaf84 with a checkmated position at depth one.
The process printed zero nodes and zero milliseconds before SIGFPE (exit 136).
Report zero NPS for unmeasurable intervals, preserving the measured time.
CI now requires all handshake replies and propagates late perft failures.
Order the embedded network download before nnue.o while retaining parallel
compilation of unrelated files. A full interactive UCI harness remains for #3.

Local Ubuntu GCC 15 AVX2 nopgo with the patch on 6f33e2d passed bench
(3,125,283 nodes), UCI and five perft cases including castling and mate.
Stub engines with missing replies or a failing exit after correct counts
were rejected. Sanitizer verification remains with CI. No strength claim.

## 2026-12-19 03:11 UTC | #9 | 6f33e2d through 29deff4

Reviewed the unsigned low-bit fix, toolchain notes, merged PR #8 and M3
evaluator, Makefile and CI tests. The original tests passed despite a sign
error. With White up a queen, changing the turn changed +1047 to -1240.
Convert from side-to-move to White perspective only at the v1 boundary.
Changing raw NNUE instead would alter negamax semantics.

WinLibs GCC 16 AVX2 -O2, net87perm.bin. All four queen-advantage cases
passed after the fix, as did the original tests. Bench counted 3,125,283
nodes. UCI returned both acknowledgments. Start depth five and checkmate
depth one returned 4,865,609 and zero nodes respectively with exit code 0.

## 2026-12-19 | Independent milestone audit #11

Reviewed 29deff4 through 6536239, then a0c1604 and b570a18. The merged
evaluator fix #10 is present. No new inline review requests were outstanding.

- M0 — validated for the documentation deliverables. Architecture, interfaces,
  roadmap, training register and ADR-0001 exist. Draft status remains. This review corrects the stale
  pre-import statement in the provenance document.
- M1 — validated for baseline import and smoke tests. The imported src tree
  at 71b4afd equals upstream v16.0 (tree e7136fde). Both push runs at
  6536239 succeeded (50438452572 and 50438449232). Local WinLibs AVX2
  -O2 nopgo with net87perm.bin passed all five original tests, UCI handshake,
  start depth 5 (4865609) and Kiwipete depth 3 (97862). Bench counted
  3125283 nodes. These are smoke results only.
- M2 — partial. Four deterministic invariant seeds and perft provide evidence.
  Differential move tests and full UCI conformance are outstanding.
- M3 — partial. The versioned white-perspective adapter passes both turn
  tests. Search still calls Eval directly. Optional heads and fallback remain.
- M5 — functional prototype. Storage and SEE are exercised offline. A negative
  exchange alone cannot establish a recurrent human weakness. No live
  integration, crash-safe storage or measured false-positive rate was shown.
- M6 — functional prototype. A single synthetic top-1/log-loss fixture checks
  arithmetic. Require held-out games, coverage and calibration before use.

Regression tests failed on legacy weakness FEN import, illegal observation
weighting and partial game replay. Preserve both v1 layouts and reject
conflicting profile kinds. Resolve UCI moves against generated legal moves
to retain special flags and commit only complete replays. Ignore impossible
observations before smoothing. All six patched tests passed locally on
b570a18. Remaining work includes validating external FENs before parsing,
atomic profile replacement and a versioned identity migration if same-ID
human and engine profiles must coexist.

## 2026-12-19 | M7 review #13 | 2b57d7b through e3f719e

Both push runs for the previous merge passed. Reviewed de1b2b5 and 50afa88.
The offline selector preferred a synthetic 31744 probe over a 31745 tablebase
win. Two INT_MAX loss records also overflowed the phase sum. Both tests
failed before the patch. Preserve forced scores, filter invalid candidates
before ranking, compare bounded differences and accumulate losses in 64 bits.
Index weakness positions once per selection to avoid repeated FEN parsing.

WinLibs AVX2 -O2 with net87perm.bin passed eight self-tests, depth-five
start perft (4865609) and bench (3125283 nodes). These checks do not measure
strength. Keep probing offline pending exposure-normalized weakness rates,
independent evidence across games, latency bounds and paired matches against
the incumbent and a pinned Stockfish build. Raw counts can reflect opportunity
frequency. Tied forced outcomes require a separate distance policy.

## 2026-12-19 | M8 review #15 | cdcd491 through 5666802

Both push checks on b2cf7c3 passed. Independent regressions reproduced a
synthetic 31745 tablebase win displaced by a remembered 31744 candidate
and precision loss saving one third. M7 and M8 now share legal candidate
and forced-result checks. Strategy outcomes use a normalized [-1,1] range.

After the #14 merge, make reused an object older than its changed phase
statistics header. The phase test crashed with Windows status 0xC0000005.
Compiler dependency files now trigger recompilation on header edits.
Verified a header timestamp change rebuilt weakness_analysis.o.

WinLibs 16.2 AVX2 -O2 with net87perm.bin passed nine test programs and
bench counted 3125283 nodes. M8 remains offline. A single historical result
can still outweigh a small search advantage. Require calibrated evidence
thresholds, timing measurements and paired games before live use.

## 2026-12-19 | Match tool audit #17 | 0765544 through 0f4b015

The original check detector missed a black pawn on b2 checking a1. The
runner assumed White starts, switched openings between colors and missed
mate on the last ply. It also trusted engine terminal reports and required
the nonstandard d command. The replacement uses chess.js 1.4.0 only in
the Node runner. Install with npm ci --prefix tools --ignore-scripts.

Five Node test groups passed. Two reversed-color Tritium self-play pairs
at 40 ms per move with a four-ply limit produced two Black mates after
f3 e5 g4 and two marked cutoffs after e4. Repeated the mate pair with a
one-ply limit. These are harness tests. Strength comparisons still need
controlled hash and thread settings, pinned binaries and nets, adequate
opening samples, measured time compliance and paired uncertainty estimates.
Do not use earlier match scores as promotion evidence.
