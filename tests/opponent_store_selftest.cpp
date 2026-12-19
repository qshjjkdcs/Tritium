// Self-test for the persistent opponent-profile store.
#include "opponent.h"

#include "move.h"

#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <string>

int main() {
  Tritium::OpponentStore store(".");

  Tritium::OpponentProfile p;
  p.id = "test-opponent";
  p.name = "Test Opponent";
  p.kind = "engine";
  p.games = 3;
  p.wins = 1;
  p.draws = 1;
  p.losses = 1;
  p.moves = {
      {"e2e4", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"},
      {"e7e5", "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"},
  };
  Tritium::Weakness w;
  w.fen = "4k3/3r4/8/8/3P4/8/8/3RK3 b - - 0 1";
  w.move = createMove(SQ_D7, SQ_D4, MT_NORMAL);
  w.category = Tritium::WeaknessCategory::TacticalBlunder;
  w.seeLossCp = 500;
  p.weaknesses.push_back(w);

  Tritium::StrategyRecord sr;
  sr.positionKey = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -";
  sr.moveUci = "e2e4";
  sr.outcome = 1.0;
  p.strategies.push_back(sr);

  // UCI move conversion round-trip.
  if (Tritium::moveToUci(w.move) != "d7d4") { std::printf("FAIL: moveToUci\n"); return 1; }
  if (Tritium::uciToMove("d7d4") != w.move) { std::printf("FAIL: uciToMove\n"); return 1; }

  if (!store.save(p)) { std::printf("FAIL: save\n"); return 1; }
  {
    std::ifstream tmp((store.pathFor("test-opponent") + ".tmp").c_str());
    if (tmp.good()) { std::printf("FAIL: temporary file left behind\n"); return 1; }
  }
  if (!store.exists("test-opponent")) { std::printf("FAIL: exists\n"); return 1; }

  Tritium::OpponentProfile q;
  if (!store.load("test-opponent", q)) { std::printf("FAIL: load\n"); return 1; }

  if (q.id != "test-opponent" || q.name != "Test Opponent") { std::printf("FAIL: identity\n"); return 1; }
  if (q.kind != "engine") { std::printf("FAIL: kind\n"); return 1; }
  if (q.games != 3 || q.wins != 1 || q.draws != 1 || q.losses != 1) { std::printf("FAIL: stats\n"); return 1; }
  if (q.moves.size() != 2) { std::printf("FAIL: move count\n"); return 1; }
  if (q.moves[0].uci != "e2e4" || q.moves[1].uci != "e7e5") { std::printf("FAIL: move uci\n"); return 1; }
  if (q.moves[1].fen.find("4P3") == std::string::npos) { std::printf("FAIL: fen\n"); return 1; }
  if (q.weaknesses.size() != 1) { std::printf("FAIL: weakness count\n"); return 1; }
  if (move_from(q.weaknesses[0].move) != SQ_D7 || move_to(q.weaknesses[0].move) != SQ_D4) { std::printf("FAIL: weakness move\n"); return 1; }
  if (q.weaknesses[0].seeLossCp != 500) { std::printf("FAIL: weakness seeLossCp\n"); return 1; }
  if (q.weaknesses[0].fen.find("3RK3") == std::string::npos) { std::printf("FAIL: weakness fen\n"); return 1; }
  if (q.strategies.size() != 1 || q.strategies[0].moveUci != "e2e4"
      || q.strategies[0].outcome != 1.0
      || q.strategies[0].positionKey != sr.positionKey) { std::printf("FAIL: strategy memory\n"); return 1; }

  // Import/export round-trip through serialize/deserialize.
  const std::string text = Tritium::serializeProfile(q);
  Tritium::OpponentProfile r;
  if (!Tritium::deserializeProfile(text, r)) { std::printf("FAIL: deserialize\n"); return 1; }
  if (r.kind != "engine" || r.weaknesses.size() != 1 || r.moves.size() != 2) { std::printf("FAIL: roundtrip\n"); return 1; }

  // Before SEE magnitude was added, the FEN immediately followed the category.
  Tritium::OpponentProfile legacy;
  if (!Tritium::deserializeProfile("id old\nkind human\nweak d7d4 tactical_blunder " + w.fen + "\n", legacy)
      || legacy.weaknesses.size() != 1 || legacy.weaknesses[0].fen != w.fen
      || legacy.weaknesses[0].seeLossCp != 0) {
    std::printf("FAIL: legacy weakness FEN\n"); return 1;
  }
  if (!store.pathFor("../outside").empty() || !store.pathFor("bad\\id").empty()
      || !store.pathFor("").empty()) { std::printf("FAIL: invalid profile id\n"); return 1; }
  Tritium::OpponentProfile mismatch = p;
  mismatch.kind = "human";
  if (store.save(mismatch)) { std::printf("FAIL: cross-kind overwrite\n"); return 1; }
  if (!store.load(p.id, q) || q.kind != "engine") return 1;
  if (!store.save(q)) { std::printf("FAIL: overwrite save\n"); return 1; }

  Tritium::OpponentProfile precise;
  precise.strategies.push_back({sr.positionKey, "e2e4", 1.0 / 3.0});
  Tritium::OpponentProfile loaded;
  if (!Tritium::deserializeProfile(Tritium::serializeProfile(precise), loaded)
      || loaded.strategies.size() != 1 || loaded.strategies.front().outcome != 1.0 / 3.0) {
    std::printf("FAIL: fractional outcome changed\n"); return 1;
  }
  if (Tritium::deserializeProfile("strat 2 e2e4 " + sr.positionKey, loaded)) return 1;
  if (Tritium::deserializeProfile("strat 1 z9z0 " + sr.positionKey, loaded)) return 1;

  std::remove(store.pathFor("test-opponent").c_str());
  std::printf("opponent_store_selftest: OK\n");
  return 0;
}
