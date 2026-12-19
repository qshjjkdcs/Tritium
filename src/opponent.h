#pragma once

#include <string>
#include <vector>

namespace Tritium {

// A single recorded move together with the position before it (opponent to
// move). `uci` is the move in UCI long-algebraic form (e.g. "e2e4").
struct RecordedMove {
  std::string uci;
  std::string fen;
};

// Persistent per-opponent profile.
struct OpponentProfile {
  std::string id;
  std::string name;
  int games = 0;
  int wins = 0;
  int draws = 0;
  int losses = 0;
  std::vector<RecordedMove> moves;
};

// Simple, dependency-free, line-based profile store.
//
// Profiles are private data and must never be committed to the repository.
class OpponentStore {
public:
  explicit OpponentStore(const std::string& dir);

  std::string pathFor(const std::string& id) const;
  bool exists(const std::string& id) const;
  bool save(const OpponentProfile& p);
  bool load(const std::string& id, OpponentProfile& out);

private:
  std::string dir_;
};

} // namespace Tritium

