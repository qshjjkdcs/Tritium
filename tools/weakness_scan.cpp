// Real-game weakness scan: counts WeaknessDetector hits among the observed
// opponent moves of the held-out (test) games.
// Input: same holdout line format: train|test id w|b uci...
// Output: JSON counts + examples.
#include "game_record.h"
#include "position.h"
#include "uci.h"
#include "weakness.h"

#include <cstdlib>
#include <iostream>
#include <map>
#include <set>
#include <sstream>
#include <string>
#include <vector>

using namespace Tritium;

constexpr char Start[] = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

int main() {
  Zobrist::init();
  Bitboards::init();
  positionInit();
  int minLoss = 0;
  if (const char* e = std::getenv("WEAKNESS_MIN_LOSS")) minLoss = std::atoi(e);
  WeaknessDetector detector(minLoss);

  std::set<std::string> ids;
  std::string line;
  size_t row = 0, tests = 0;
  long moves = 0, flagged = 0;
  std::map<int, long> hist;
  std::vector<std::string> examples;

  while (std::getline(std::cin, line)) {
    ++row;
    std::istringstream input(line);
    std::string split, id, side, token;
    if (!(input >> split) || split[0] == '#') continue;
    if (!(input >> id >> side) || !ids.insert(id).second || (side != "w" && side != "b")
        || (split != "train" && split != "test")) {
      std::cerr << "Invalid split, duplicate id or invalid color at row " << row << '\n';
      return 1;
    }
    std::vector<std::string> movelist;
    while (input >> token) movelist.push_back(token);
    OpponentProfile game;
    if (recordOpponentGame(game, Start, side == "w" ? WHITE : BLACK, movelist) < 0 || game.moves.empty()) {
      std::cerr << "Illegal game at row " << row << '\n';
      return 1;
    }
    if (split == "train") continue;
    ++tests;
    for (const auto& sample : game.moves) {
      Position pos;
      pos.setToFen(sample.fen);
      std::string uci = sample.uci;
      const Move m = UCI::stringToMove(pos, uci);
      if (m == MOVE_NONE) { std::cerr << "Bad uci at row " << row << '\n'; return 1; }
      ++moves;
      Weakness w;
      if (detector.analyze(pos, m, w)) {
        ++flagged;
        ++hist[w.seeLossCp];
        if (examples.size() < 10) {
          examples.push_back(sample.fen + " " + sample.uci + " seeLossCp=" + std::to_string(w.seeLossCp));
        }
      }
    }
  }
  std::cout << "{\"testGames\":" << tests << ",\"observerMoves\":" << moves
            << ",\"flagged\":" << flagged << ",\"rate\":" << (moves ? double(flagged) / moves : 0.0)
            << ",\"seeLossHistogram\":{";
  bool firstH = true;
  for (const auto& [v, c] : hist) { std::cout << (firstH ? "" : ",") << "\"" << v << "\":" << c; firstH = false; }
  std::cout << "},\"examples\":[";
  for (size_t i = 0; i < examples.size(); ++i)
    std::cout << (i ? "," : "") << "\"" << examples[i] << "\"";
  std::cout << "]}\n";
  return 0;
}
