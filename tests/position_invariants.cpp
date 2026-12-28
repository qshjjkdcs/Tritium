// Property/fuzz test: after random legal move sequences, the position's
// board, bitboards, piece counts and Zobrist/material keys must stay
// mutually consistent.
#include "movegen.h"
#include "position.h"
#include "zobrist.h"

#include <cstdint>
#include <cstdio>

static uint64_t rngState = 0x9E3779B97F4A7C15ULL;
static uint32_t rnd() {
  rngState ^= rngState << 13;
  rngState ^= rngState >> 7;
  rngState ^= rngState << 17;
  return (uint32_t)rngState;
}

static uint64_t recomputeKey(const Position& pos) {
  uint64_t k = 0;
  for (int sq = 0; sq < SQUARE_NB; ++sq) {
    const Piece pc = pos.board[sq];
    if (pc != NO_PIECE)
      k ^= ZOBRIST_PSQ[pc][sq];
  }
  k ^= ZOBRIST_CASTLING[pos.castlingRights];
  if (pos.epSquare != SQ_NONE)
    k ^= ZOBRIST_EP[fileOf(pos.epSquare)];
  if (pos.sideToMove == WHITE)
    k ^= ZOBRIST_TEMPO;
  return k;
}

static bool invariantsOk(const Position& pos) {
  // board[] <-> bitboards consistency and per-piece counts.
  int boardCount[PIECE_NB] = {0};
  for (int sq = 0; sq < SQUARE_NB; ++sq) {
    const Piece pc = pos.board[sq];
    if (pc == NO_PIECE) continue;
    boardCount[pc]++;
    const Bitboard bb = squareBB(Square(sq));
    if (!(pos.pieces(piece_color(pc)) & bb)) { std::printf("FAIL: color bb square %d\n", sq); return false; }
    if (!(pos.pieces(piece_type(pc)) & bb)) { std::printf("FAIL: type bb square %d\n", sq); return false; }
  }
  for (int pc = 1; pc < PIECE_NB; ++pc) {
    const int expected = BitCount(pos.pieces(piece_color(Piece(pc))) & pos.pieces(piece_type(Piece(pc))));
    if (boardCount[pc] != expected) { std::printf("FAIL: piece %d count (%d vs %d)\n", pc, boardCount[pc], expected); return false; }
  }
  if (BitCount(pos.pieces(WHITE, KING)) != 1 || BitCount(pos.pieces(BLACK, KING)) != 1) {
    std::printf("FAIL: kings missing\n"); return false;
  }

  // Zobrist key and material keys.
  if (recomputeKey(pos) != pos.key) { std::printf("FAIL: key mismatch\n"); return false; }

  uint64_t pk = 0, npk[2] = {0, 0};
  for (int sq = 0; sq < SQUARE_NB; ++sq) {
    const Piece pc = pos.board[sq];
    if (pc == NO_PIECE) continue;
    if (piece_type(pc) == PAWN) pk ^= ZOBRIST_PSQ[pc][sq];
    else npk[piece_color(pc)] ^= ZOBRIST_PSQ[pc][sq];
  }
  if (pk != pos.pawnKey) { std::printf("FAIL: pawnKey mismatch\n"); return false; }
  if (npk[WHITE] != pos.nonPawnKey[WHITE] || npk[BLACK] != pos.nonPawnKey[BLACK]) { std::printf("FAIL: nonPawnKey mismatch\n"); return false; }

  return true;
}

int main() {
  Zobrist::init();
  Bitboards::init();
  positionInit();

  const struct { const char* fen; bool dead; } materialCases[] = {
    {"7k/8/8/8/8/8/8/4K3 w - - 0 1", true},
    {"7k/8/8/8/8/8/8/4KB2 w - - 0 1", true},
    {"7k/8/8/8/8/8/8/4KN2 w - - 0 1", true},
    {"7k/8/8/8/8/8/8/4KNN1 w - - 0 1", false},
    {"2b4k/8/8/8/8/8/8/1B2K3 w - - 0 1", true},
    {"2b4k/8/8/8/8/8/8/2B1K3 w - - 0 1", false},
    {"2n4k/8/8/8/8/8/8/2B1K3 w - - 0 1", false},
    {"7k/8/8/8/8/8/8/1BB1K3 w - - 0 1", false},
    {"7k/8/8/8/8/8/P7/4K3 w - - 0 1", false},
    {"7k/8/8/8/8/8/8/4KR2 w - - 0 1", false},
  };
  for (const auto& materialCase : materialCases) {
    Position pos;
    pos.setToFen(materialCase.fen);
    if (pos.isInsufficientMaterial() != materialCase.dead) {
      std::printf("FAIL: insufficient-material mismatch %s\n", materialCase.fen);
      return 1;
    }
  }
  std::printf("insufficient material cases: OK\n");

  {
    // Moving the knight off e4 discovers a rook check on e8; the knight on c5
    // does not itself attack e8, so direct quiet-check generation misses it.
    Position pos;
    pos.setToFen("4k3/8/8/8/4N3/8/8/K3R3 w - - 0 1");
    MoveList direct, full;
    getQuietChecks(pos, &direct);
    getFullQuietChecks(pos, &full);
    const Move discovered = createMove(SQ_E4, SQ_C5, MT_NORMAL);
    bool directHas = false, fullHas = false;
    for (int i = 0; i < direct.size(); ++i)
      directHas |= direct[i].move == discovered;
    for (int i = 0; i < full.size(); ++i) {
      fullHas |= full[i].move == discovered;
      if (!pos.isLegal(full[i].move)) {
        std::printf("FAIL: full quiet-check generator returned illegal move\n");
        return 1;
      }
      Position next = pos;
      DirtyPieces dirty;
      next.doMove(full[i].move, dirty);
      if (!next.checkers) {
        std::printf("FAIL: full quiet-check generator returned non-check\n");
        return 1;
      }
    }
    if (directHas || !fullHas) {
      std::printf("FAIL: discovered quiet check missing from full generator\n");
      return 1;
    }
    MoveList combined;
    getQuietChecks(pos, &combined);
    getDiscoveredQuietChecks(pos, &combined);
    bool combinedHas = false;
    for (int i = 0; i < combined.size(); ++i) {
      combinedHas |= combined[i].move == discovered;
      for (int j = i + 1; j < combined.size(); ++j)
        if (combined[i].move == combined[j].move) {
          std::printf("FAIL: discovered quiet-check append produced duplicate move\n");
          return 1;
        }
    }
    if (!combinedHas) {
      std::printf("FAIL: discovered-only quiet-check append missed the check\n");
      return 1;
    }
    std::printf("full quiet-check discovered check: OK\n");
  }

  const char* fens[] = {
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",
    "8/2P5/8/8/8/8/8/k6K w - - 0 1",
    "r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2N2N2/PPP2PPP/R1BQ1RK1 w - - 0 8"
  };

  for (size_t f = 0; f < sizeof(fens) / sizeof(fens[0]); ++f) {
    Position pos;
    pos.setToFen(fens[f]);
    if (!invariantsOk(pos)) { std::printf("FAIL: seed %d initial\n", (int)f); return 1; }

    for (int step = 0; step < 600; ++step) {
      MoveList all, legal;
      getStageMoves(pos, ADD_ALL_MOVES, &all);
      for (int i = 0; i < all.size(); ++i)
        if (pos.isLegal(all[i].move))
          legal.add(all[i].move);
      if (legal.size() == 0) break; // checkmate/stalemate

      const Move m = legal[rnd() % legal.size()].move;
      DirtyPieces dp;
      pos.doMove(m, dp);
      if (!invariantsOk(pos)) { std::printf("FAIL: seed %d step %d\n", (int)f, step); return 1; }
    }
    std::printf("seed %d: OK\n", (int)f);
  }

  std::printf("position_invariants: OK\n");
  return 0;
}
