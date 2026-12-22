# Fusion training dataset acquisition plan — 2026-12-22

Goal: replace/augment circular self-play shallow-search labels with an exceptionally
stronger, legal, reproducible supervised dataset for Tritium NNUE in Fusion.

## Why

Current Fusion data is self-play by the base net with `searchCp` labels from the same
net at depth 5/6. Candidates lower validation loss (0.94 → ~0.585) but never pass the
32-game promotion gate (0 accepted / 86 registered). Need better signal, not more LR.

## Sources (license check before use)

1. **Lichess open database** — monthly standard rated PGN (zstd), CC0/public data.
   Download page https://database.lichess.org/. Use rated games only with timestamps,
   ratings, result. Prefer high-average-rating months/games (e.g. both players ≥2200)
   and time controls ≥ blitz.
2. **Lichess Elite Database** (optional) if licence allows; otherwise filter the public DB.
3. **Strong-engine labels** — evaluate sampled positions with a strong teacher (e.g. a
   Stockfish build; keep version/hash in provenance). Avoid using Tritium's own shallow
   search as both teacher and target.
4. **Endgame/tablebase**: 3–7 piece Syzygy WDL/DTZ labels for exact outcomes.

## Collection pipeline

1. Download PGN to an excluded data dir; record URL/date/SHA-256/license.
2. Parse with `tools/training_dataset.mjs` (game-level split + dedup keys already there).
3. Filter: legal FENs, plausible clocks, non-terminated results, min rating, min plies,
   time controls; reject duplicates and known bad FENs.
4. Split **by game** into train/val/test (e.g. 80/10/10), repartition every position by
   that game key — never position-level random.
5. Evaluate positions with teacher: capture `searchCp` (side-to-move POV), depth/nodes,
   optional WDL, and teacher version. Store target as existing trainer format.
6. Cap class/phase imbalance (opening/middlegame/endgame), dedupe near-identical
   positions, cap max positions per game to avoid one long game dominating.
7. Produce `fusion-runs/.../pgn-labelled.jsonl` with source provenance fields.

## Integration & evaluation

- Feed a controlled candidate cycle with new dataset; use clean-start + validation-loss
  early stopping already added (default LR 0.0003), do not change gate.
- Measure: validation loss, 32-game gate (existing), then longer paired Elo when a
  candidate is accepted. Keep training/validation/test disjoint by game.
- Record dataset manifest SHA/rows/splits and exact teacher version in docs and status.
- Keep sync namespaces/pipelines separate; no personal data uploaded (public game data and
  model artifacts only).

## First concrete slice

- ~50k–200k positions from a few thousand high-rated games with 10–20k teacher-labelled
  positions, enough to test whether stronger labels produce an accepted Tritium candidate.
- If licensing/download size is an issue, start with the smallest high-quality official
  Lichess month slice and scale only after a measured improvement.
