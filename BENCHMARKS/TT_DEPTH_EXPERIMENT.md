# TT depth fail-high experiment (v0.1.47 candidate)

- Change: ttDepth >= depth + (ttScore >= beta) on fail-high TT cutoff (upstream f90784d claim +2.0 Elo).
- 80 games, 100 ms/move, seed 21, all 50 openings, vs frozen Obsidian 16.0 AVX2.
- Result: +9 -8 =63 -> 50.6%, +4.3 Elo descriptive (not significant). 1 ply-limit draw.
- Decision: neutral -> reverted, not kept.
