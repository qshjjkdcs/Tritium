# Component Interfaces

Status: `DRAFT (Phase 0)` · Owner: DeepSeek · Review: Astra

## 1. Versioning and compatibility

- Interfaces are versioned with `major.minor`. Breaking changes require an ADR
  and an explicit compatibility/migration note.
- The search hot path must remain operational if an optional model is missing,
  corrupt, incompatible, too slow or returns invalid output (safe fallback).
- Quantities with different meanings are never silently combined: centipawns
  (`Score`), WDL probabilities, policy probabilities/logits, and
  opponent-response probabilities are distinct types.

## 2. Inherited (Obsidian v16.0) interfaces

### 2.1 Core types (`src/types.h`)

- `Score = int` (centipawns). Mate/tablebase sentinels: `SCORE_MATE = 32000`,
  `SCORE_TB_WIN = SCORE_MATE_IN_MAX_PLY - 1`, `MAX_PLY = 127`.
- `Square` (0..63, A1=0), `File`, `Rank`, `Color`, `PieceType`, `Piece`
  (`makePiece(color, type)`, `piece_type`, `piece_color`).
- `Key = uint64_t` (Zobrist), `Bitboard = uint64_t`, `Move = int`.
- `CastlingRights` bitmask; `CASTLING_DATA` / `CASTLING_PATH` tables.

### 2.2 Move encoding (`src/move.h`)

- `Move` is a 16-bit value: `src(6) | dest<<6 | type<<12 | extra<<14`.
- `MoveType`: `MT_NORMAL`, `MT_CASTLING`, `MT_EN_PASSANT`, `MT_PROMOTION`.
- Promotion `extra = promoType - KNIGHT`; castling `extra` indexes the
  castling table.

### 2.3 Position (`src/position.h`)

- `struct alignas(32) Position`: side to move, en-passant square, castling
  rights, `byColorBB[2]`, `byPieceBB[8]`, `board[64]`, half-move clock, game
  ply, `key`, `pawnKey`, `nonPawnKey[2]`, `checkers`, `pinners`,
  `blockersForKing[2]`.
- API: `pieces(...)`, `kingSquare`, `attackersTo`, `updatePins`,
  `updateAttacks`, `updateKeys`, `removePiece`/`putPiece`/`movePiece`,
  `doMove(Move, DirtyPieces&)`, `doNullMove`, `isPseudoLegal`, `isLegal`,
  `seeGe`, `keyAfter`, `setToFen`, `toFenString`.
- `positionInit()` is called once at startup.

### 2.4 Move generation and ordering

- `src/movegen.h` produces legal (or pseudo-legal) move lists.
- `src/movepick.cpp` provides staged move ordering (TT move, captures ordered
  by SEE/history, killers, quiets).

### 2.5 Search (`src/search.h`)

- `Search::Settings` holds time limits, node/depth limits, position and
  previous positions.
- `Search::Thread` runs iterative-deepening PVS + qsearch; per-thread
  `completeDepth`, `nodesSearched`, `tbHits`.
- `perft<root>(Position&, depth)`, `initLmrTable()`, `init()`.

### 2.6 Evaluation (`src/evaluate.h`, `src/nnue.h`)

- `Score Eval::evaluate(Position&, bool isRootStm, NNUE::Accumulator&)`.
- `NNUE::evaluate(Position&, Accumulator&)` returns a raw score; `loadWeights()`
  loads the embedded network.
- Accumulator API: `addPiece`, `movePiece`, `removePiece`, `doUpdates`,
  `reset`, `refresh`; `DirtyPieces` describes the last move for incremental
  updates.

### 2.7 UCI (`src/uci.h`, `src/ucioption.cpp`)

- Options: `Contempt`, `ContemptOverrides`, `Hash`, `Clear Hash`, `Threads`,
  `Move Overhead`, `SyzygyPath`, `Minimal`, `MultiPV`, `UCI_Opponent`.

### 2.8 Threads and tablebase

- `src/threads.h` (`Threads::setThreadCount`).
- Fathom tablebase API (`src/fathom/src/tbprobe.h`) for Syzygy probes.

## 3. Tritium target interfaces (NOT STARTED)

### 3.1 Evaluator

- `Evaluator::evaluate(State&) -> Score` (primary, authoritative).
- `WdlHead::predict(State&) -> (P(win), P(draw), P(loss))`.
- `PolicyHead::priors(State&) -> move priors` (ordering only).
- `EvaluatorAdapter` trait for experimental models.

### 3.2 Opponent intelligence

- `OpponentProfile` (versioned, evidence, confidence, freshness).
- `identify(moveSequence) -> IdentityEstimate`.
- `predictResponse(State&, Move) -> ResponseDistribution`.
- `weaknesses(State&) -> [Weakness]` (confirmed/suspected).

### 3.3 Data / training

- `DatasetManifest` (id, schema, licence, digests, splits).
- `TrainingJob` / `Experiment` (config, seeds, baseline, results).
- `ModelRegistry` (version, parent, metrics, promotion status).

### 3.4 AutonomousDeveloper

- `Task`, `Job`, `Result`, `PromotionGate` interfaces.

Each Tritium interface above is a target; its concrete definition and tests
are produced at the start of the corresponding milestone.

