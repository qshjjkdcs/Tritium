# M6 frozen calibration study

**Decision. Keep the existing default.** Top-confidence calibration improved
both metrics against exponent 1.1 and beat uniform on log loss. It failed to
beat uniform on top-label expected calibration error (ECE) in both populations.
The overall calibrated ECE exceeded uniform by 0.01281. No live change.

## Locked design

See issue #49 and the pre-score entry in EVIDENCE_LOG.md. Code 907b8f0
was pushed before scoring. Neither previously studied account was used.
The final labels were unavailable to the fitting and selection functions.
The same fixed final set is now spent. Use new data for any future design.

Source is the [CC0 Lichess database](https://database.lichess.org/),
[January 2013 standard rated PGN](https://database.lichess.org/standard/lichess_db_standard_rated_2013-01.pgn.zst).
Use original decompressed bytes, SHA256
8963b6a1620a0e9c77e5515a0744ec133e86869487188af047bb0a74400dee37.
Compressed SHA256 aa40b3671fa3cf1072eb182892cd90b0e1e003a4a5943492f64b77e7f3fd1635.
Keep replays and per-decision forecasts local. The committed JSON has
aggregate results only.

Freeze histories on January 1–10 UTC at 180, 300 or 600 seconds without
increment. Rank accounts on history volume alone, break ties lexically
and assign the top 60 cyclically to three disjoint target cohorts. Omit
games between selected accounts, ambiguous targets and duplicate source
IDs (duplicates abort). Use both colours of the designated account only.
No replacements for inactive targets. Each target gets a fresh predictor
trained exclusively on its own earlier history. No adaptation on scored
games. Days 11, 18 and 24 are excluded. Only game starts are recorded, so
the full-day gaps assume these short games did not span an embargo.
No claim of directly verified end times or independent natural persons.

| Phase in January | Active targets | History games | Scored games | Decisions | Covered |
|---|---:|---:|---:|---:|---:|
| Fit 12–17 | 17 | 1,040 | 575 | 21,260 | 1,645 |
| Select 19–23 | 15 | 909 | 526 | 17,956 | 1,617 |
| Final 25–31 | 17 | 1,042 | 808 | 27,969 | 2,730 |

Skipped 5, 7 and 11 records respectively across history and scoring
for replay errors or fewer than four plies. Different targets have
different opponents, with incidental opponents allowed to recur.

Use the C++ frozen predictor at alpha 0.5, exponent 1.1. Fit 11 monotone
blocks to covered top-hit indicators via pooled adjacent violators after
combining equal confidences. Use right-closed steps with endpoint clipping.
For N legal moves and K leaders, feasible top mass is between 1/N and
1/K. Mix toward uniform to soften or toward equal mass on the leaders
to sharpen. Cap the mixing fraction at 1 minus 1e-8 before shrinkage to
preserve positive tails, ties and ordering. The fitted map is monotone.
Feasibility constraints vary by legal set. Forced and flat forecasts
remain unchanged. Uncovered forecasts stay uniform for all methods.

Calibration covered log losses for weights 0, 0.25, 0.5, 0.75 and 1 were
1.41483, 1.19070, 1.06603, 0.99519 and 1.23222. Select **0.75** by
minimum loss, preferring smaller weights on ties. No refit or final sweep.

## Final results

| Population | Method | Top 1 | Log loss (nats) | ECE |
|---|---|---:|---:|---:|
| Covered | Calibrated | 87.66% | 0.81907 | 0.19508 |
| Covered | T=1.1 | 87.66% | 1.32499 | 0.43876 |
| Covered | Uniform | 0.37% | 3.31880 | 0.03744 |
| Overall | Calibrated | 13.80% | 3.01217 | 0.02597 |
| Overall | T=1.1 | 13.80% | 3.06155 | 0.03725 |
| Overall | Uniform | 5.28% | 3.25616 | 0.01315 |

Paired differences are calibrated minus control. Negative favours calibration.

| Population | Control | Log loss difference [95% interval] | ECE difference [95% interval] |
|---|---|---|---|
| Covered | T=1.1 | -0.50592 [-0.53440, -0.47556] | -0.24368 [-0.24907, -0.23661] |
| Covered | Uniform | -2.49972 [-2.54232, -2.45515] | +0.15764 [+0.14459, +0.17073] |
| Overall | T=1.1 | -0.04938 [-0.05372, -0.04516] | -0.01128 [-0.01574, -0.00786] |
| Overall | Uniform | -0.24399 [-0.25873, -0.22935] | +0.01281 [+0.01076, +0.01473] |

Resample whole games with replacement 2,000 times, seed 1927, same draw
for every arm. Use 788 games with coverage or all 808. Pool decision counts
and signed gaps before recomputing ten equal-width bin ECE in every draw.
Use percentile ranks 50 and 1950. Intervals are conditional on this model
and cohort. Repeated games within accounts can narrow game-level intervals
relative to account-level uncertainty. They are marginal intervals.
Uniform uses the first lexical UCI move to break ties, so its hit rate and
ECE depend on move ordering. ECE measures only top confidence. Just 9.76%
of final decisions had coverage. Do not extrapolate to modern blitz or Elo.

## Reproduction

Windows AVX2 -O2, Node 24.15.0, chess.js 1.4.0. Use a standard zstd
decoder supporting concatenated frames, including skippable frames.
Run from the repository root with the decompressed PGN outside Git.

    npm ci --prefix tools --ignore-scripts
    make -f tools/holdout.mk holdout build=avx2 OPTIMIZE=-O2
    node --test tests/holdout.test.mjs tests/m6_calibration.test.mjs
    node tools/m6_study.mjs /path/to/january.pgn

Compare with [aggregate JSON](M6_ISOTONIC.json). The optional holdout
--forecasts output contains test-game ordinal, coverage, uniform hit,
baseline hit, zero-based truth rank and the ranked probability vector.
Treat it as private. The flag bypasses legacy calibration environment
variables. Ordinary holdout and live search are unchanged.

See [old versus new match design](PAIRED_ELO.md) before strength testing.
