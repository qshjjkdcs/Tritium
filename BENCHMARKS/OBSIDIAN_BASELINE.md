# Frozen Obsidian 16.0 comparison baseline (owner direction, 2026-12-20)

**Owner direction:** preserve Obsidian 16.0 as a **frozen comparison baseline** and
independently improve every major subsystem. Ultimately, Tritium must demonstrate
its own **measurable playing-strength gains through controlled testing**.

## Baseline

- Upstream: `github.com/gab8192/Obsidian` (Tritium is built on it — see README).
- Reference rating: CCRL lists **Obsidian 16.0 at 3604 on one CPU** (proxy only;
  keep rating-list and time-control context separate).
- Status: to be frozen by hash. ChatGPT (owner-directed) built Obsidian 16.0 and
  current Tritium with the same compiler and network and is comparing moves/scores/
  node counts/speed on 100 positions.
- Freeze record (to fill): commit, network file SHA-256, compiler/flags, binary SHA-256.

## Rules

- Do not change the Obsidian 16.0 baseline binaries or network; treat them as
  read-only reference artefacts.
- Independent improvements to Tritium subsystems must be measured against the
  frozen baseline (controlled, pre-registered, paired openings / colour reversal,
  pair-bootstrap intervals as in BENCHMARKS/PAIRED_ELO.md).
- No Elo/strength claim without the controlled test; a single proxy comparison
  or a pilot is not a strength claim.

## Frozen 2026-12-21 (DeepSeek pilot)

- Binary: Obsidian160-avx2.exe from the official GitHub release v16.0 (https://github.com/gab8192/Obsidian/releases/download/v16.0/Obsidian160-avx2.exe), 32,239,104 bytes.
- SHA-256: 00F9F5566E815275E29FEC85F1E4D1DFF0B8301CEB23F6BB79DE68DCDCE98743. UCI id: "Obsidian 16.0", author Gabriele Lombardo.
- Local copy (outside repo): C:\Users\ihfie\Downloads\Obsidian160-avx2.exe

## Pilot comparison 2026-12-21 (Tritium v0.1.35 vs Obsidian 16.0)

- tools/uci_match.mjs, 8 games, movetime 100 ms, seed 1, single opening startpos (paired colours), maxPlies 300.
- Result: +0 -0 =8, score 0.500, elo diff 0.0. Zero ply-limit draws.
- Limitations: one opening, 8 games, 100 ms/move -> NOT strength evidence; no conclusion about surpassing Obsidian.
- Next: larger controlled match with varied openings and pre-registered pairing to test for any difference.
- Raw: BENCHMARKS/obsidian160_pilot_2026-12-21.json

## Opening-varied 40-game match 2026-12-21 (Tritium v0.1.36 vs Obsidian 16.0)

- tools/uci_match.mjs, 40 games, movetime 100 ms, seed 1, 20 openings from BENCHMARKS/clock_pilot/openings.json (each played with both colours), maxPlies 300.
- Result: +6 -6 =28, score 0.500 (50.0%), Elo diff 0.0; zero ply-limit draws.
- Interpretation: NO measurable difference at this time control in this sample; this does NOT demonstrate surpassing Obsidian 16.0. A genuine strength improvement is still required before any "surpass" claim.
- Raw: BENCHMARKS/obsidian160_match_40g_2026-12-21.json

## Network file

- Tritium embedded network: net87perm.bin, SHA-256 26CC34CC2F8DF06D2C0C0CC0C2FADE6CD354326C5C73E363FA6284D3E3362B16 (restored to repo root from an actions-runner copy after a clean; ignored by git; required by tools/nnue_train.py tests).
- Obsidian160-avx2.exe has its own embedded network; match uses each exe as released.

## net89 candidate test 2026-12-21 (Tritium v0.1.37 net89perm.bin vs Obsidian 16.0)

- Change: embedded network switched from net87perm.bin to upstream Obsidian HEAD default net89perm.bin (sha B7ABA52339040FD65F66B18E8E84A079F8BAD19746A1633A65818CCFEC358B8F, from Obsidian-nets nets release). Upstream commit messages reported net changes at ~+5 to +8 Elo in their SPRT.
- Set A (seed 1, 40 games, 20 openings, 100 ms/move): +5 -3 =32, score 52.5% (+17.4 descriptive).
- Set B (seed 11, same openings, 100 ms/move): +2 -2 =36, score 50.0%.
- Combined 80 games: +7 -5 =68 -> 51.25% (+8.7 descriptive Elo). 95% CI includes zero. NOT significant; exploratory (not pre-registered) - no strength claim.
- Raw: BENCHMARKS/obsidian160_net89_seed1_40g_2026-12-21.json, BENCHMARKS/obsidian160_net89_seed11_40g_2026-12-21.json
- Need: pre-registered larger paired test (and/or SPRT) before calling this a gain.
