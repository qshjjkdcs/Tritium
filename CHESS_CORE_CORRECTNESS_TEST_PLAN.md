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

**NOT STARTED.** Will be implemented in Phase 1/2 once the baseline is imported
and a toolchain is available.

