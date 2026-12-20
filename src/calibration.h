#pragma once
#include <filesystem>
#include <memory>
#include <string>

namespace Deuterium {
// One local learner. Scores use L/D/W from the human's perspective.
struct Level {
  std::string results;
  int target() const;
  bool ready() const { return results.size()==2; }
  bool record(char outcome);
  bool load(const std::filesystem::path&);
  bool save(const std::filesystem::path&) const;
};

class Game {
  struct State;
  std::unique_ptr<State> state;
  void refresh();
public:
  std::string board, legal, last;
  std::wstring reason;
  bool black=false, thinking=false, check=false;
  int opponent=1400;
  char outcome=0;
  Game();
  ~Game();
  void start(bool asBlack,int elo);
  bool humanTurn() const;
  bool play(std::string uci);
  void resign();
  void requestReply();
  bool poll();
  void stop();
};
}
