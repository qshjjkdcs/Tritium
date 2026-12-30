# Xenon validation openings — 2026-12-30

Fresh 1,000-opening validation book for confirmatory Xenon work. These roots were not used by any earlier Xenon screen. The retired `BENCHMARKS/clock_pilot/openings.json` book is excluded by root.

## Provenance

- Source: [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) at commit `48a8c0e733facfdc9a3723fe882e51ec28014074` (CC0). The five catalogue TSV files and their SHA-256 digests are recorded in `metadata.json`.
- Selection salt: `2026-12-30-xenon-validation-v1`.
- Selection order: SHA-256 of `salt + ":" + raw TSV row`.
- Eligibility: valid PGN, 6–14 plies, non-terminal, unique board/turn/castling/EP root. 3,865 catalogue rows yielded 2,397 eligible unique roots after excluding the 50 pilot roots.
- Balance judge: public release `Tritium-0.1.89.exe`, SHA-256 `b2dd6219cd2f624e7db7ff63c6e37798d6870b846f17340ca704bf79080e64ea`, UCI go depth 8 with Threads 1, Hash 16, MultiPV 1. Keep `|score cp| <= 45` and reject mate scores. 1,718 positions were evaluated; 718 were rejected by evaluation; 1,000 were selected.
- Output: `openings.json`, SHA-256 `34205bbfb7d0b128933472a135b466fc285fb41b17d37915ff0882959dd6539b`.

Regenerate from a local checkout of the pinned catalogue (path passed separately):

```
node tools/xenon_validation_openings.mjs --source <catalogue-dir> \
  --out BENCHMARKS/xenon_validation_2026-12-30/openings.json \
  --metadata BENCHMARKS/xenon_validation_2026-12-30/metadata.json \
  --target 1000 --salt 2026-12-30-xenon-validation-v1 \
  --exclude BENCHMARKS/clock_pilot/openings.json \
  --judge Tritium-0.1.89.exe --judge-depth 8 --max-abs-cp 45
```

`metadata.json` records the source files, exclusions, judge details and output hash.

## Use

- Treat this book as fresh validation data. Do not use it for exploratory tuning before a confirmatory campaign and do not edit it after seeing outcomes.
- **Used status:** the book was used in the pre-registered confirmatory campaign
  SC-20261230-03 (Maximum vs Normal, 8,000 pairs). That campaign was rejected
  with a negative result; see
  `BENCHMARKS/xenon_campaign_20261230_maximum/README.md`. Do not reuse this book
  as an unseen confirmation set for a later candidate.
- The 1,000 roots come from only 106 catalogue families, so confirmatory analyses must include the pre-registered opening-cluster bootstrap as a robustness requirement, not only the naive paired bootstrap.
- The balance judge is an older release binary and is not one of the two match arms. Its evaluation reduction cannot be attributed to either current Xenon mode.
