// Self-test for the optional policy/move-prior head contract (M3).
#include "move_prior.h"

#include "opponent.h" // moveToUci
#include "movegen.h"
#include "position.h"
#include "zobrist.h"

#include <cmath>
#include <cstdio>

int main() {
  Zobrist::init();
  Bitboards::init();
  positionInit();

  Tritium::HeuristicMovePrior prior;

  // Start position: 20 legal moves, normalized, all legal.
  {
    Position pos;
    pos.setToFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
    const auto entries = prior.prior(pos);
    double sum = 0.0;
    for (const auto& e : entries) {
      if (!pos.isLegal(e.move)) { std::printf("FAIL: illegal move in prior\n"); return 1; }
      if (!(e.prior > 0.0)) { std::printf("FAIL: non-positive prior\n"); return 1; }
      sum += e.prior;
    }
    std::printf("startpos prior entries = %zu\n", entries.size());
    if (entries.size() != 20) { std::printf("FAIL: move count\n"); return 1; }
    if (std::fabs(sum - 1.0) > 1e-9) { std::printf("FAIL: sum %.12f\n", sum); return 1; }
  }

  // Capture of an undefended pawn should be the top-prior move (after 1.e4 d5).
  {
    Position pos;
    pos.setToFen("rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2");
    const auto entries = prior.prior(pos);
    std::printf("top move = %s prior %.4f\n", Tritium::moveToUci(entries.front().move).c_str(),
                entries.front().prior);
    if (Tritium::moveToUci(entries.front().move) != "e4d5") {
      std::printf("FAIL: capture not top prior\n");
      return 1;
    }
  }

  // Promotion gets a large prior; queen promotion should be the top move.
  {
    Position pos;
    pos.setToFen("4k3/P7/8/8/8/8/8/4K3 w - - 0 1");
    const auto entries = prior.prior(pos);
    std::printf("promotion top = %s\n", Tritium::moveToUci(entries.front().move).c_str());
    if (Tritium::moveToUci(entries.front().move) != "a7a8q") {
      std::printf("FAIL: promotion prior\n");
      return 1;
    }
  }

  std::printf("move_prior_selftest: OK\n");
  return 0;
}
