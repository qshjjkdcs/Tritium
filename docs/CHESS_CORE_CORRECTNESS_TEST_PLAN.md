# Chess Core Correctness Test Plan

Status: `DRAFT (Phase 0)` · Owner: DeepSeek · Review: Astra

## 1. Objective

A dedicated correctness gate for the inherited and modified chess core. A
plausible evaluation or a successful game is not evidence that the position
state is correct.

## 2. Required suites

1. **Perft** against known reference counts, including castling, en passant,
   promotions, checks, and special-move positions.
2. **Differential testing** against an independent trusted rules
   implementation.
3. **Property-based / fuzz testing** of FEN parsing, move generation,
   make/unmake, repetition handling, hashing and state restoration.
4. **Explicit coverage** of castling rights, en passant, promotions, check,
   checkmate, stalemate, repetition, fifty-move, insufficient material.
5. **Invariants** for board state, piece counts, side to move, Zobrist keys,
   NNUE accumulator state and make/unmake reversibility.
6. **Sanitizer builds** (ASan/UBSan) and stress tests for memory safety,
   undefined behaviour, concurrency and long-running search.
7. **UCI conformance** including malformed input, stop/ponder, time-control
   edges and clean shutdown.

## 3. Gating rule

A change to move generation, position representation, hashing, search state or
incremental NNUE updates must pass this suite before playing-strength testing.

## 4. Status

**In development.** Run the existing perft and invariant suites plus the
interactive gate after building a fresh binary. Use Node 22 or later.

```sh
npm ci --prefix tools --ignore-scripts
node tools/core_gate.mjs ./Tritium
```

The gate compares the complete depth-two move breakdown with chess.js 1.4.0.
It covers direct FEN loading, deterministic legal walks through UCI, castling,
en passant including a pin, underpromotion, checks, mate and stalemate.
It also rejects a king move into check and exercises readiness during
infinite search, stop, legal bestmove and clean exit. Failure blocks this
workflow. The branch protection policy is managed separately.

Local verification on 40ce582 plus the patch (WinLibs 16.2, AVX2, -O2,
net87perm.bin) matched 110 positions, 3060 root moves and 91005 replies.
The previous parser accepted d1e1 under a rook attack. The new parser
applies the generator's legality check before applying any matching move.
Nine native tests and five match-tool tests passed. Bench counted 3125283
nodes. Repetition and draw policy, malformed FEN, ponder, timing stress and
incremental NNUE parity still require dedicated verification.

### Terminal positions and depth limits

The interactive gate requires one bestmove 0000 at checkmate and stalemate
with one and two workers. Search exits before indexing an empty root list.
Depth-zero perft returns the root count of one. Previously it started an
ordinary search. Missing, negative, oversized or partially parsed depths
are rejected with an info string. Search depth starts at one and the upper
bound follows the existing MAX_PLY - 4 search limit. Clock and ponder
semantics need separate coverage.

### UCI search limits (Astra implementation, #28)

Reviewed 739100b. Its roadmap matches the merged scope of #26 and #27.
The merged source at b935085 matched the previously tested combined tree.
On that source, go wtime bad depth 7 dropped the depth limit and still
searched after 750 ms. Both go movetime 0 depth 7 and go wtime 0 btime 0
depth 7 reached 5,854 nodes from startpos.

The interactive gate now rejects malformed numeric limits before search.
Clocks and increments are bounded to INT64_MAX / 50 because TimeMan adds
up to 49 increments. Zero own clock or movetime requests one emergency
iteration. This preserves legal root selection at the cost of some latency.
A zero opponent clock alone must not shorten a positive own budget.
Use completed depth and legal replies as deterministic checks. Absolute
deadline overshoot under load and ponder transitions remain unmeasured.

Windows AVX2 GCC -O2, net87perm.bin. The gate failed first on the malformed
clock before the change. Afterward 110 positions, 3,060 branches, 91,005
leaves and interactive checks passed. Differential seed 1 matched 16/16
at depth two. Bench stayed at 3,125,283 nodes.

### FEN validation (DeepSeek implementation)

`isValidFen()` (src/position.cpp) validates untrusted FEN before
`Position::setToFen`: 4-6 fields, 8 ranks of exactly 8 squares, exactly one
king per side, side w/b, non-duplicate castling letters, valid en-passant
square, numeric clocks and no trailing tokens. UCI `position fen` now prints
`info string invalid fen` and leaves the previous position unchanged.
Self-test: tests/fen_validation_selftest.cpp (4 valid + 8 invalid cases).

### M2 ponder review at 35fd4c5 (Astra, #30)

Reproduced a premature bestmove on go ponder depth 1 before ponderhit.
The original controller also modified ordinary search settings concurrently
with worker reads. Keep settings fixed during search and publish a separate
budget start on hit. Preserve elapsed search time for NPS. A completed
search sleeps at publication until hit, stop or quit, including terminal
positions. Poll the budget in the existing node checks so a hit need not
wait for a deep iteration to finish.

Windows AVX2 GCC -O2, net87perm.bin. The extended ponder gate failed before
the fix and passed after it with one and two threads. Timing stress passed
18 cases. The core gate passed 110 positions, make test and shadow-check
passed and bench remained 3,125,283 nodes. No ThreadSanitizer run or
worst-case deadline guarantee. Review remains open for long position
histories, FEN counter ranges, M3 search overhead and M5 concurrent saves.
The M4 GUI and later roadmap prototypes still need separate audits.
