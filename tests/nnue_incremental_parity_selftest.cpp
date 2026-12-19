// Incremental NNUE accumulator parity: after each move the doUpdates path
// (same as search) must equal a fresh refresh for both colors, and the NNUE
// evaluation must match exactly.
#include "nnue.h"
#include "position.h"
#include "movegen.h"
#include "zobrist.h"

#include <cstdio>
#include <cstring>

int main() {
  Zobrist::init();
  Bitboards::init();
  positionInit();
  NNUE::loadWeights();

  const char* startFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  int totalPlies = 0;

  for (unsigned seed = 1; seed <= 2; ++seed) {
    Position pos;
    pos.setToFen(startFen);

    NNUE::Accumulator prev;
    prev.refresh(pos, WHITE);
    prev.refresh(pos, BLACK);
    prev.kings[WHITE] = pos.kingSquare(WHITE);
    prev.kings[BLACK] = pos.kingSquare(BLACK);

    uint64_t state = 0x9E3779B97F4A7C15ULL * seed;
    for (int ply = 0; ply < 120; ++ply) {
      state ^= state << 13;
      state ^= state >> 7;
      state ^= state << 17;

      MoveList moves;
      getStageMoves(pos, ADD_ALL_MOVES, &moves);
      Move legal[256];
      int count = 0;
      for (int i = 0; i < moves.size(); ++i)
        if (pos.isLegal(moves[i].move)) legal[count++] = moves[i].move;
      if (count == 0) break;
      const Move move = legal[state % unsigned(count)];

      NNUE::Accumulator next;
      pos.doMove(move, next.dirtyPieces);
      for (Color side = WHITE; side <= BLACK; ++side) {
        next.kings[side] = pos.kingSquare(side);
        next.updated[side] = false;
      }
      for (Color side = WHITE; side <= BLACK; ++side) {
        if (NNUE::needRefresh(side, prev.kings[side], next.kings[side]))
          next.refresh(pos, side);
        else
          next.doUpdates(next.kings[side], side, prev);
      }

      NNUE::Accumulator fresh;
      fresh.refresh(pos, WHITE);
      fresh.refresh(pos, BLACK);
      fresh.kings[WHITE] = pos.kingSquare(WHITE);
      fresh.kings[BLACK] = pos.kingSquare(BLACK);

      if (std::memcmp(next.colors, fresh.colors, sizeof next.colors) != 0) {
        std::printf("FAIL: accumulator mismatch at seed %u ply %d\n", seed, ply);
        return 1;
      }
      if (NNUE::evaluate(pos, next) != NNUE::evaluate(pos, fresh)) {
        std::printf("FAIL: nnue eval mismatch at seed %u ply %d\n", seed, ply);
        return 1;
      }

      prev = next;
      totalPlies++;
    }
  }

  std::printf("nnue_incremental_parity_selftest: OK (%d plies)\n", totalPlies);
  return 0;
}
