#pragma once

#include "types.h"
#include "weakness.h"

#include <string>
#include <vector>

struct Position;

namespace Tritium {

// A single recorded move together with the position before it (opponent to
// move). `uci` is the move in UCI long-algebraic form (e.g. "e2e4").
struct RecordedMove {
  std::string uci;
  std::string fen;
};

inline bool validOutcome(double value) { return value >= -1.0 && value <= 1.0; }

// A remembered outcome for an (opponent, position, move) triple (strategy
// memory). `positionKey` is the FEN without the move counters.
struct StrategyRecord {
  std::string positionKey;
  std::string moveUci;
  double outcome = 0.0; // e.g. +1 win, 0 draw, -1 loss
};

// Persistent per-opponent profile.
struct OpponentProfile {
  std::string id;
  std::string name;
  std::string kind = "human"; // "human" or "engine" (identity separation)
  int games = 0;
  int wins = 0;
  int draws = 0;
  int losses = 0;
  std::vector<RecordedMove> moves;
  std::vector<Weakness> weaknesses;
  std::vector<StrategyRecord> strategies;
};

// UCI move <-> internal Move conversion (normal, promotion, castling).
std::string moveToUci(Move move);
Move uciToMove(const std::string& uci);

// Import/export text form of a profile.
std::string serializeProfile(const OpponentProfile& p);
bool deserializeProfile(const std::string& text, OpponentProfile& out);

// Analyse an opponent move in `before`; if it is a detected weakness, append
// it to the profile and return true.
bool analyzeAndRecord(OpponentProfile& profile, const Position& before, Move move);

// Record a move the opponent played in `before` (appends to profile.moves)
// and run weakness analysis on it. Returns true when a weakness was recorded.
bool recordOpponentMove(OpponentProfile& profile, const Position& before, Move move);

// Simple, dependency-free, line-based profile store.
//
// Profiles are private data and must never be committed to the repository.
class OpponentStore {
public:
  explicit OpponentStore(const std::string& dir);

  std::string pathFor(const std::string& id) const;
  bool exists(const std::string& id) const;
  // Replace one snapshot. False includes contention. Reload and reconcile
  // evidence before retrying. A save does not merge concurrent edits.
  bool save(const OpponentProfile& p);
  bool load(const std::string& id, OpponentProfile& out);

private:
  std::string dir_;
};

} // namespace Tritium
