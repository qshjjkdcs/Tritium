# M6 chronological prediction check

This offline tool tests how much history helps, how often it applies and what
a full profile scan costs. It does not update search or persist a profile.

## Run from the repository root

```sh
npm ci --prefix tools --ignore-scripts
make -j2 -f tools/holdout.mk holdout build=avx2
node --test tests/holdout.test.mjs
node tools/synthetic_holdout.mjs | ./holdout
```

Use a clean build when changing compiler flags. On Windows use mingw32-make
and ./holdout.exe. For local consented data, pipe plain text to the executable.
Each invocation is one opponent and one configuration. Each row contains the
split, unique game ID, opponent color and alternating UCI moves from startpos.

```text
train g01 w e2e4 e7e5 g1f3
test g02 b d2d4 d7d5
```

Use private local files outside the repository. The tool emits aggregates.
The caller must order games by date and deduplicate sources before assigning
IDs. The tool rejects duplicate IDs, training after testing, illegal moves,
games without an opponent decision and empty test splits. It cannot verify
timestamps or detect relabeled duplicates. Omit training for a cold start.
Never pool identities to increase coverage.

## Interpretation

Freeze history at the first test game. Score every held-out opponent move
including misses. The control is uniform over legal moves. The adaptive arm
uses the current Laplace predictor and the same uniform fallback on misses.
Coverage counts decisions with a prediction before fallback. The shadow index
groups records by exact FEN including move counters. Its move ordering,
probabilities and observation counts must match the full scan on every query.

Top-1 breaks ties in lexical UCI order. Log loss uses natural logarithms.
Brier is the sum of squared class errors averaged across positions. ECE is
the weighted absolute gap between top-choice accuracy and confidence in ten
equal-width bins, including 1 in the last bin. Each bin reports count, hits
and summed confidence. ECE can be unstable with small samples. Query timings
in microseconds alternate scan and index order. They include FEN lookup and
prediction, exclude game replay and scoring, and report index build separately.
The shadow index duplicates training records in memory. No live latency budget
or memory bound has been established.

## Synthetic check on 65f2b67 with this patch

WinLibs GCC 16.2 AVX2 -O2, net87perm.bin, Node 24.15, chess.js 1.4.0.
Seed 1927 generated 500 training games and 100 test games of up to 12 plies.
White changed its opening distribution halfway through the test split.
Later moves were sampled uniformly. These are deliberately artificial games.
The initial generator used low-order random bits and produced a biased first
move. The committed generator scales the full unsigned output instead.

| Predictor | Top-1 | Log loss | Brier | ECE |
|---|---:|---:|---:|---:|
| Uniform | 1.83% | 3.2400 | 0.9579 | 0.0256 |
| History with fallback | 6.00% | 3.4293 | 0.9666 | 0.0602 |

History covered 152 of 600 decisions. The index matched the scan for all 600.
Across three runs on the same fixture, scan mean was 4.52–4.86 µs, median
3.3–3.6 and p95 9.1–9.3. Index mean was 2.48–2.56 µs, median 0.8–0.9 and
p95 8.8–9.0. Building 2058 keys from 3000 moves took 0.85–1.28 ms.

Keep this offline. More top-choice hits coincided with worse probability
quality under drift. Test confidence shrinkage and change detection on new
chronological and opponent-disjoint data before adoption. These timings cover
one workload. Neither these games nor this uniform control measure Elo.

## Optional online experiment, issue #22

Run `node tools/drift_trials.mjs` after building holdout. For arbitrary local
inputs use `./holdout --online`. Frozen results remain unchanged. Two separate
online arms predict before learning each reply, using a fresh exact-FEN index
for one opponent per process. The expanding arm uses the current Laplace
predictor. The mixture starts at equal weights for uniform, all history and
recent counts (retention 0.85 per visit, both count models use alpha 0.5).
After scoring, update weights by reply likelihood and redistribute 2% equally.
Forced replies do not change mixture weights. These are experimental defaults.

Synthetic first moves, 32 streams per condition, 80 initial observations and
120 scored per stream. Lower mean natural log loss is better. Intervals are
approximate paired 95% t intervals across seed-level differences only.

| Condition | Uniform | Frozen | Expanding | Mixture | Mixture minus expanding |
|---|---:|---:|---:|---:|---:|
| Stable | 2.996 | 0.712 | 0.669 | 0.683 | +0.01333 to +0.01340 |
| Switch halfway | 2.996 | 2.685 | 1.483 | 1.129 | -0.371 to -0.337 |
| Uniform | 2.996 | 3.089 | 3.061 | 3.005 | -0.064 to -0.048 |

On the original 600-decision fixture the expanding and mixture arms scored
3.193 and 2.984. Local mean/median/p95 query times in microseconds were
7.50/4.5/24.1 and 4.75/3.9/8.4 respectively, including legal generation.
Joint state updates took 1.31/0.6/1.2. Single run, same WinLibs build as above.
State grows with the stream. The stable regression and lack of independent
human or engine tests preclude deployment. No Elo inference.
