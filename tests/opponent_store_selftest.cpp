// Self-test for the persistent opponent-profile store.
#include "opponent.h"

#include <cstdio>
#include <cstdlib>
#include <string>

int main() {
  Tritium::OpponentStore store(".");

  Tritium::OpponentProfile p;
  p.id = "test-opponent";
  p.name = "Test Opponent";
  p.games = 3;
  p.wins = 1;
  p.draws = 1;
  p.losses = 1;
  p.moves = {
      {"e2e4", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"},
      {"e7e5", "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"},
  };

  if (!store.save(p)) { std::printf("FAIL: save\n"); return 1; }
  if (!store.exists("test-opponent")) { std::printf("FAIL: exists\n"); return 1; }

  Tritium::OpponentProfile q;
  if (!store.load("test-opponent", q)) { std::printf("FAIL: load\n"); return 1; }

  if (q.id != "test-opponent" || q.name != "Test Opponent") { std::printf("FAIL: identity\n"); return 1; }
  if (q.games != 3 || q.wins != 1 || q.draws != 1 || q.losses != 1) { std::printf("FAIL: stats\n"); return 1; }
  if (q.moves.size() != 2) { std::printf("FAIL: move count\n"); return 1; }
  if (q.moves[0].uci != "e2e4" || q.moves[1].uci != "e7e5") { std::printf("FAIL: move uci\n"); return 1; }
  if (q.moves[1].fen.find("4P3") == std::string::npos) { std::printf("FAIL: fen\n"); return 1; }

  std::remove(store.pathFor("test-opponent").c_str());
  std::printf("opponent_store_selftest: OK\n");
  return 0;
}

