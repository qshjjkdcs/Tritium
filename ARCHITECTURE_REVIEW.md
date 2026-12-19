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
