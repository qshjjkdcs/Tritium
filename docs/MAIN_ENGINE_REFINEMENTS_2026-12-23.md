# Main engine refinements — en-passant capture classification (2026-12-23)

Goal: improve the desktop Tritium main engine with reproducible evidence.
Training-strength experiments remain paused; this is search-correctness/move-ordering work,
not a strength claim.

## Fixed

1. **Capture-history victim for en passant** — `ca95297`
   - `piece_type(board[move_to(move)])` returned `NO_PIECE_TYPE` for an en-passant capture
     because its destination square is empty. Capture history was scored/updated under
     the wrong bucket.
   - Added `Position::capturedType(Move)` which returns `PAWN` for `MT_EN_PASSANT`.
   - Used by MovePicker capture scoring and the search capture-history lookup/update sites.
   - Added `tests/captured_type_selftest.cpp`.

2. **Remaining capture/noisy classifications** — `a231ba9`
   - Search continuation-history bucket uses `capturedType` so en passant takes the capture
     path.
   - Correction history is no longer updated for an en-passant best move as if it were quiet.
   - Optional move-prior weighting and HumanLike style scoring now count en passant as a
     capture (previously its captured value was zero).
   - `bestMoveCap` safely handles `MOVE_NONE`.

3. **En-passant SEE** — `65905c3`
   - `Position::seeGe` previously returned `true` for every non-normal move, so a losing
     en-passant capture could never be pruned by SEE.
   - En passant now uses the captured pawn value, removes the captured pawn's actual square
     from occupancy, and runs the exchange evaluation.
   - Added free-vs-defended en-passant SEE tests.

4. **Stronger regression** — `b8024aa`
   - `captured_type_selftest` also checks that the optional move prior ranks the en-passant
     capture as its top move.

## Verification and benchmark

- `make test build=avx2`: all native selftests pass, including the new en-passant
  capture-history, move-prior and SEE cases.
- UCI conformance: 22/22 after each committed batch.
- Core gate: passed.
- Randomized differential perft (chess.js, 40 positions, depth 3, seed 7): 40/40 matched.
- Bench node counts on this host (same net, AVX2 build):
  - v0.1.88 baseline: **3,763,105**
  - after `ca95297`: **3,538,878** (−6.0% vs baseline)
  - after `a231ba9`: **3,653,725** (−2.9% vs baseline; extra classification corrections)
  - after `65905c3`: **3,629,540** (−3.6% vs baseline)

NPS measurements were noisy on this shared machine, so no throughput/Elo claim is made.
Node-count reduction is treated only as a move-ordering signal.

## Rejected experiment (not committed)

- Implementing SEE for capture-promotions (using promoted-piece value) passed the added
  correctness tests but raised bench nodes to **3,896,528** (+7.4% vs 3,629,540).
  It was reverted; the working tree was rebuilt and returned to 3,629,540 nodes.
  Quiet promotions continue to bypass SEE because they capture no material to compare.
