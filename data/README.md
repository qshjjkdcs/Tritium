# Human-game validation sample

**Audit correction (#63).** The historical commands below select a fixed
colour in file order and mix players. For prospective player assessment
use --player and follow [the chronological audit](../BENCHMARKS/M6_CHRONOLOGY.md).

- Source: Lichess public API, https://lichess.org/api/games/user/german11?max=100&rated=true&perfType=blitz
  (public games of one account; fetched 2026-12-19 for offline validation only, not redistributed).
- Filter: skip non-Standard variants and FEN-setup games (converter does this).
- Usable: 90 games -> tool holdout.exe: 72 train / 18 test, 474 positions, covered 48 (10.1%).
- Result (tiny sample, no strength claim):
  - uniform: top1 3.16%, logLoss 3.395, brier 0.953, ECE 0.0246
  - adaptive: top1 8.86%, logLoss 3.251, brier 0.919, ECE 0.0239
- Reproduce: node tools/pgn_to_holdout.mjs data/human_sample100.pgn --legacy --side w > data/human_sample100.txt
  then pipe the txt into holdout.exe.
- The 5-game sample (data/human_sample.pgn) was a smoke test.

The PGN/txt files are git-ignored; data/README.md records provenance.

## 400-game sample (2026-12-19)
- Source: same Lichess API, max=400 rated blitz -> 348 usable lines.
- 278 train / 70 test, 1938 positions, covered 248 (12.8%).
- uniform top1 3.66%, logLoss 3.340, brier 0.947, ECE 0.0254.
- adaptive top1 12.23%, logLoss 3.128, brier 0.899, ECE 0.0377.
- Adaptive top-1/logLoss improve; calibration (ECE) is slightly worse. Still a small sample; no strength claim.

## 1000-game sample (2026-12-19)
- Lichess API max=1000 rated blitz -> 868 usable. 694 train / 174 test, 4927 positions, covered 737 (15.0%).
- uniform top1 4.16%, logLoss 3.297, brier 0.9415, ECE 0.0206.
- adaptive top1 13.54%, logLoss 3.047, brier 0.886, ECE 0.0336.
- Same trend as smaller samples: accuracy/logloss improve, ECE worsens; still no strength/calibration claim.

## Independent player sample
- DrNykterstein rated blitz, max=300 -> 300 usable, coverage 8.6%. T=1.1 vs T=1.0: logLoss 3.1332 vs 3.1386, ECE 0.02433 vs 0.02440. Provenance: same Lichess API, fetched 2026-12-19.

## Reproduce
- 1000-game sample: node tools/pgn_to_holdout.mjs data/human_sample1000.pgn --legacy --side w > data/human_sample1000.txt; then: Get-Content data/human_sample1000.txt | .\holdout.exe
- 400-game and 100-game samples: same with data/human_sample400.pgn / data/human_sample100.pgn
- Independent player sample: data/human_sample_other.pgn (DrNykterstein, 300 usable)
- Temperature: set env TRITIUM_HOLDOUT_TEMP=1.1 before holdout.exe; alpha: TRITIUM_HOLDOUT_ALPHA=1.0
- Fetched via Lichess API: https://lichess.org/api/games/user/<user>?max=N&rated=true&perfType=blitz (Accept: application/x-chess-pgn)
