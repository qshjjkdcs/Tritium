# Main engine audit & refinements — 2026-12-22

Goal: meaningfully refine the main Tritium engine code (not Fusion training; training goal archived).

## Fixes made

1. **Time manager tiny-clock clamp** (`src/timeman.cpp`, commit 48ceab4)
   - `maximumTime = time*0.8 - MoveOverhead` could be negative with tiny remaining clocks; the time
     check could invert. Clamp maximumTime to >=1 and optimumTime to <= maximumTime.
   - Build passed; UCI conformance 22/22; core gate (110 positions, 3060 branches, 91005 leaves,
     interactive UCI) passed.

2. **Transposition-table losing-mate score bug** (`src/tt.cpp`, commit 2b4680d)
   - `Entry::store` losing-mate branch tested old member `score` instead of incoming `_score`:
     `else if (score <= SCORE_TB_LOSS_IN_MAX_PLY) _score -= ply;`.
     The ply-distance adjustment could be skipped/wrongly applied. Now uses `_score`.
   - Build passed; UCI conformance 22/22; core gate passed.

3. **Settings Feedback name removal** (`src/native_gui.cpp`, `src/gui_bundle.cpp`, commit a8e0a9c)
   - Removed the owner's name from Feedback strings/placeholder/status; consent sentence says
     "the Tritium team". Mailto inbox unchanged internally.

4. **Sub-engine subtitles now end FOR TRITIUM** (`src/subsystems.h`, `src/deuterium_gui.cpp`, a8e0a9c)
   - Protium/Helium/Beryllium/Boron/Argon/Xenon/Fusion/Deuterium all end with "FOR TRITIUM".
   - Fusion currently "LOCAL TRAINING COMPANION FOR TRITIUM"; later Fusion builds should use
     "LOCAL TRAINING MODULE FOR TRITIUM" (comment in subsystems.h).

## Audit evidence (no bug found → no change)

- `g++ -Wall -Wextra -fsyntax-only` over search, timeman, uci, ucioption, position, nnue:
  29 warnings reviewed — idioms/sign noise/unused params, no actionable bug.
- `-Wshadow` pass: 2 warnings (ply param shadowing member; both intentional) — no bug.
- Randomized perft-3 differential: 20 random legal positions vs chess.js — all totals matched.
- Existing gates: UCI conformance 22/22; core gate 110 positions / 91,005 leaves / interactive UCI.

## Still open

- No measured Elo claim for the fixes (correctness fixes; dedicated TT mate-score regression test
  still to add).
- Audit areas: search extensions/reductions, TT replacement policy, UCI/timing stress, threads.
- Xenon/En Croissant report: simple interactive UCI with Xenon attached Normal/Boost/Maximum all
  returned bestmove; still needs real repro details.
- Latest public release v0.1.80; develop contains unreleased engine fixes + old-goal WIP.
