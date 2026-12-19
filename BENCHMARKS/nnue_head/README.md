# NNUE perspective and bounded output experiment

Offline development evidence for #57, based on 618beab. Keep the champion.
All scores below use raw network units from the moving side. The UCI eval
command displays the raw score from White and separately prints normalized cp.
After 1.e4 the old trainer returned +224.02 while the corrected result is
-65.67 (engine raw White +65). All 530 validation positions sampled every
fifth row matched after truncation, across eight output buckets.

## Controlled ablation

Bench4 has 26,633 rows. The trainer respects pipeline game assignments,
excludes test from training and validation, drops unfinished games using
selfplay.meta.json (37 ply-limit games, 7,278 rows across splits), and
removes validation boards with the same placement and turn as any train row.
This leaves 14,444 train rows from 121 games and 2,242 validation rows from
19 games. This historical corpus was already used by earlier trainers.
No independent final test claim. For diagnosis only, the old cand_e1 on
the original 400-row cross-split sample still collapsed with corrected
inference (std 77.50 vs 752.03, correlation .151).

One epoch, seed 1, constant LR .002, feature LR .0002, no replay. Each
full SGD cell uses identical training order and weights. Swap only
fen_features and backward between 618beab and this patch during training,
score the last quantized epoch with corrected inference in every cell,
before any checkpoint fallback. BCE uses sigmoid(raw / 400) and is
unweighted. A constant half scores .693147.

| Training perspective | Gradients | BCE | Std | Pearson vs champion | Sign agreement | Mean absolute drift |
|---|---|---:|---:|---:|---:|---:|
| Champion | unchanged | .590057 | 833.79 | 1 | 100% | 0 |
| White first | old | .687317 | 106.96 | .25975 | 64.32% | 408.90 |
| White first | corrected | .678656 | 141.03 | .39605 | 62.04% | 397.30 |
| Moving side first | old | .580710 | 740.88 | .98119 | 82.56% | 101.03 |
| Moving side first | corrected | .579819 | 729.08 | .98455 | 84.34% | 98.34 |
| Moving side first | bounded L3 | .589893 | 832.74 | .9999992 | 99.29% | 1.65 |

Perspective dominates the observed collapse here. Fixing both gradients
restores the signed square derivative and applies 1/16256 to matrix and
feature gradients. The feature floor uses a straight-through estimate.
Casting only selected features reduced one local 200-position inference
pass from 2.93 s to .015 s including FEN parsing. This single timing is
a smoke check, with no implication for engine speed.

## Bounded L3

The opt-in anchored head caches frozen activations and fits a target of
90% frozen champion sigmoid plus 10% finished outcome. This is static
self-distillation. It adds no deeper search information. After each
sample rescale the bucket weight and bias delta together if their absolute
sum exceeds .999 times the raw budget divided by 400. Clipped inputs lie
in [0,1], so the stored parameter bound is 7.990 raw before arithmetic
rounding. Observed p95 drift 4.45, maximum 6.05, start position 76.36.
The tiny loss difference has no demonstrated statistical significance.
The next trial should compare deeper exact search labels with this control
on newly generated games, verifying side, normalization, depth and bounds.

## Replay

Python 3.12.14, NumPy 2.3.5, OPENBLAS_NUM_THREADS=1. Set D to the same
local bench4 directory. Automatic sibling metadata lookup applies to
training.jsonl. Use --meta explicitly for other filenames. Unsplit data
needs game identities for validation. --val-frac 0 disables validation
only on unsplit data. Filters and row limits apply to training only.

~~~sh
python tools/nnue_train.py --data "$D/training.jsonl" --meta "$D/selfplay.meta.json" --out control.bin
python tools/nnue_train.py --data "$D/training.jsonl" --meta "$D/selfplay.meta.json" --anchored-head --out anchor.bin
npm ci --prefix tools --ignore-scripts
mingw32-make -j4 nopgo build=avx2 OPTIMIZE=-O2
python tests/test_nnue_train.py
cp Tritium.exe ../nn12champ.exe
mingw32-make -W src/nnue.cpp -j4 nopgo build=avx2 OPTIMIZE=-O2 EVALFILE=anchor.bin
node tools/uci_match.mjs --engine-a ../nn12champ.exe --engine-b ./Tritium.exe --games 8 --movetime 50 --seed 5 --openings BENCHMARKS/nnue_head/openings.txt --out replay.json
~~~

Use a fresh isolated Windows checkout with the champion net. The last
build replaces the local test executable. Wall-clock games can differ.
SHA-256 identifiers for the local run follow.

~~~text
training.jsonl    f91993f6ec3b376a66ed6dacae6c236c884f6a3b97a0680c98dee25ee3e41af9
selfplay.meta.json dc2acb7b45d4ecef53ccd868c10aaf8bf67a918135aa06198ff3a8703bfca934
net87perm.bin     26cc34cc2f8df06d2c0c0cc0c2fade6cd354326c5c73e363fa6284d3e3362b16
anchor.bin        026913c93a3efdd2f8f5cfe6e44550c6467858c605623608758afe581fabd64d
champion exe      6e633c1955c57e68f6a19d2e332330069a8d0bfbab1122f3a6aa9c67b8a418c1
candidate exe     7936f2a3f355dd0c7c5bd979ebd8f94f0c1417d968d69258d3e12590832b2105
~~~

Two independent training runs produced the same anchor bytes.
The [match log](match.json) records 0W 8D 0L, six repetitions, one
insufficient-material draw and one fifty-move draw. No failures or
ply-limit draws. Pair scores [1,1,1,1] give a degenerate bootstrap.
The promotion gate rejected the candidate. No Elo inference.

## Batch and Tritium search follow-up

The merge at c22b88f kept the perspective fix and lost the concurrent
mini-batch and target switches. Restore both with the schedule measured in
optimizer steps. Invert Tritium's UCI normalization (100 cp per 240 raw,
up to integer truncation) before dividing by 400. Do not apply this scale
to a different teacher without validating that teacher's score contract.
Search collection clears game state for each row and rejects bounds, mate,
secondary PV and wrong-depth results. Older labels lack these assurances.
Use the champion binary for the following commands.

~~~sh
node tools/search_targets.mjs --engine ../nn12champ.exe --data "$D/training.jsonl" --stride 10 --depth 5 --out exact5.jsonl
python tools/nnue_train.py --data exact5.jsonl --meta "$D/selfplay.meta.json" --batch 32 --target-field searchCp --out search5.bin
python tools/nnue_train.py --data exact5.jsonl --meta "$D/selfplay.meta.json" --batch 32 --target-field target --out outcome.bin
~~~

2,654 of 2,664 scores retained, then 1,439 train and 225 validation rows.
Same one-epoch settings and seed as above. The depth-5 model reduced
validation half squared error in logit space from .3631 to .3298.
Outcome BCE was .600014 for champion, .595775 for search and .599167
for outcome training. Mean absolute drift was 16.72 raw for search vs
2.23 for outcome. The search objective moved evaluations further.
For comparison on the full finished-game split, batch 32 outcome
training scored .587741 BCE, 823.16 std and 14.54 mean absolute drift.
These are different samples. Neither batch candidate has match evidence.
