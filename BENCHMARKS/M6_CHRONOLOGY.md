# Chronological player audit (#49, #63)

The 1,000-game sample documented in data/README.md has 868 usable games.
At 992c6e4 the converter preserved descending UTC order (867 of 867
adjacent pairs) and selected White in every game. Only 442 were White
games for the target. The original measurements describe a mixture of
players using a future-trained model. Do not cite them as prospective
evidence for personalization.

For local offline reproduction run node tools/pgn_to_holdout.mjs with
the sample path and --player followed by the exact verified account tag.
Pipe directly to holdout or weakness_scan. Keep moves private. The
explicit --legacy --side w mode reproduces the mixed historical aggregate
in file order. Side alone and implicit player selection are disabled.
For a strict split supply UTCEndDate and UTCEndTime in UTC for each
training game. The sample lacks completion times. Reproduce these exploratory
numbers with --assume-non-overlap only after checking that assumption.
Known overlaps are rejected even with this option. Conflicting GameId
records are rejected within the account namespace.
Use only one verified account namespace. Confirm the timestamps refer
to non-overlapping games. The converter does not establish identity
or licensing. It rejects ambiguous colours and missing UTC timestamps
in player mode, removes duplicate games with identical time, players
and moves, and keeps simultaneous starts on the same side of the split.

Windows AVX2 -O2, 694 training games and 174 test games, alpha 0.5.
Reproduced with the original engine tools and again with #62 holdout.
All results include uncovered decisions using the uniform fallback.

| Method | Top 1 | Log loss | Brier | ECE |
|---|---:|---:|---:|---:|
| File order, White, exponent 1.1 | 0.13659 | 3.03595 | 0.88367 | 0.02772 |
| Chronological target, uniform | 0.04856 | 3.24419 | 0.93741 | 0.01909 |
| Chronological target, exponent 1 | 0.16671 | 2.94933 | 0.86831 | 0.03808 |
| Chronological target, exponent 1.1 | 0.16671 | 2.93906 | 0.86508 | 0.03778 |

File order covered 762 of 4,927 decisions with 100 SEE flags, 36 at
threshold 100. Chronological target covered 694 of 4,283 with 67 flags,
15 at threshold 100. The decision sets differ. Compare methods within
the same split only. SEE measures normal capture exchange estimates,
not verified tactical errors. The exponent improved log loss slightly
while ECE remained worse than uniform. These games already informed
development. Keep the result exploratory.

For the next study freeze a development/calibration/test date boundary
and reserve independent accounts. Fit monotone confidence calibration
only on covered development forecasts, with separate calibration games
for choosing shrinkage. Preserve the total probability and order of
legal replies. Report calibration and log loss on the untouched final
period with paired game-level intervals, both covered and overall.

Player windows use inclusive --from and exclusive --to. Supply YYYY-MM-DD
or UTC timestamps with seconds and Z. Training and test games must finish
before --to. Missing end times require the same explicit assumption.

### Fixed profile cutoff

Use --test-from 2026-12-18 with --player to freeze all earlier history and
score every later game. This replaces --train-frac. Appending future games
cannot shift the cutoff. The sample lacks completion times, so this local
replay used --assume-non-overlap. This differs from fitting a second model
inside the final window. The cutoff and exponents were already explored.
No independent validation or default change is implied.

726 training games, 142 test games, 3,592 decisions, 568 covered.

| Method | Top 1 | Log loss | Brier | ECE |
|---|---:|---:|---:|---:|
| Uniform | 0.04733 | 3.24533 | 0.93817 | 0.01829 |
| Exponent 1.1 | 0.16175 | 2.94635 | 0.86647 | 0.03374 |
| Exponent 2.4 | 0.16175 | 2.92491 | 0.85372 | 0.03154 |

The [locked independent study](M6_ISOTONIC.md) tests this protocol.
Calibration improved on T=1.1 but missed uniform ECE. The final cohort
is now spent. Keep the research implementation offline.
