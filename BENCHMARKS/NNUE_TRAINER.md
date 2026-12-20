# NNUE trainer experiments (2026-12-20)

Trainer: `tools/nnue_train.py` (numpy). Data: `%TEMP%/selftrain_bench4` = 200 self-play
games @20 ms with pilot openings, 26,633 records (200-game cycle 308.3 s).

**Pre-fix runs are invalid** (before PR #77, the forward put White first even on
Black-to-move positions, so they collapsed; see `BENCHMARKS/nnue_head/`). They are
listed only to explain the history.

## Post-PR-77 runs (perspective + gradient fixes)

| run | targets | lr | epochs | val | BCE vs champion | corr | gate (50 ms) |
|---|---|---:|---:|---:|---:|---:|---|
| champion | — | — | — | — | .5927 | 1 | — |
| depth-5 full, 1 ep | searchCp MSE | .002 | 1 | .1730 | .5865 | .978 | 16g 50%; 32g seed9 −32.7 [−100,+33]; 64g seed12 −49.2 [−83,−16] |
| depth-5 full, 3 ep | searchCp MSE | .002 | 3 | .1646 | .5863 | .978 | 32g seed10 −65.9 [−124,−22] |
| depth-8, 1/5 sample | searchCp MSE | .002 | 1 | .1353 | .5915 | .981 | 32g seed11 −112 [−177,−44] |
| depth-5 full, lr .0005 | searchCp MSE | .0005 | 1 | .1604 | .5850 | .987 | 16g seed13 50%; 32g seed14 −10.9 [−54.7,+32.7] |
| depth-5 full, lr .0002 | searchCp MSE | .0002 | 1 | .1663 | .5848 | .991 | 16g seed15 53.1% A; 32g seed16 +10.9 [−32.7,+54.7]; 64g seed17 −16.3 [−49.2,+16.3] |
| anchored L3 head | WDL | .01 (head) | 3 | — | .589927 vs .590057 | .999999 | 32g seed18 +10.9 [−32.7,+54.7] |

All gates returned `accepted=false` (paired-bootstrap: require CI lower > 0 and
non-degenerate). No promotion, no Elo claim. Best candidates are around parity;
search-target distillation with a low LR is the most promising direction.

## Pre-fix runs (invalid)

| run | val | 50 ms match |
|---|---:|---|
| WDL lr .002 x1 (26.6k) | .7007 | champion 8–0 |
| WDL lr .002 x10 (7.5k) | .7032 | champion 8–0 |
| lr .0002 | .7435 | champion 7W 1D |
| decisive-boost 3 | .7044 | 10 ms .75 (degenerate); 50 ms .031 |
| skip-draws | .7302 | champion 8–0 |
| freeze features+L1 (head) | .7084 | champion 8–0 |

These "improved" val loss only by collapsing eval std 759 → 69 cp (pearson .11).

## Next steps
- Lower LR search-target tuning / mixing searchCp with WDL.
- More self-play data with corrected trainer, larger gates (≥64 games) before any claim.
- Anchored-head with search-target init or new games.
