// Self-test for FEN validation (M2 robustness: malformed FEN handling).
#include "position.h"
#include "zobrist.h"

#include <cstdio>

int main() {
  Zobrist::init();
  Bitboards::init();
  positionInit();

  const char* good[] = {
      "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",
      "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2",
      "4k3/8/8/8/8/8/8/4K3 b - -",
  };
  for (const char* f : good)
    if (!isValidFen(f)) { std::printf("FAIL: valid rejected: %s\n", f); return 1; }

  const char* bad[] = {
      "",
      "8/8/8/8/8/8/8/8 w - - 0 1", // no kings
      "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR x KQkq - 0 1", // side
      "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBN w KQkq - 0 1",  // short rank
      "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq e9 0 1", // bad ep
      "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkqx - 0 1", // castling
      "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - x 1",   // clock
      "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1 extra",
  };
  for (const char* f : bad)
    if (isValidFen(f)) { std::printf("FAIL: invalid accepted: %s\n", f); return 1; }

  std::printf("fen_validation_selftest: OK\n");
  return 0;
}
