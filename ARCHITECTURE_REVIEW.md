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
