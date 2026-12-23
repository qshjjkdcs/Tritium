#include "humanlike.h"

#include "move.h"
#include "movegen.h"
#include "position.h"

#include <algorithm>
#include <cctype>
#include <cmath>

namespace Tritium {

namespace {

struct SkillRow {
  const char* name;
  HumanSkill skill;
  int maxDepth;
  int temperature;
};

constexpr SkillRow kSkills[] = {
    {"beginner", HumanSkill::Beginner, 2, 400},
    {"casual", HumanSkill::Casual, 3, 200},
    {"intermediate", HumanSkill::Intermediate, 4, 100},
    {"advancedclub", HumanSkill::AdvancedClub, 6, 50},
    {"expert", HumanSkill::Expert, 8, 20},
    {"master", HumanSkill::Master, 12, 5},
};

struct StyleRow {
  const char* name;
  HumanStyle style;
};

constexpr StyleRow kStyles[] = {
    {"balanced", HumanStyle::Balanced},
    {"aggressive", HumanStyle::Aggressive},
    {"conservative", HumanStyle::Conservative},
    {"positional", HumanStyle::Positional},
    {"material-oriented", HumanStyle::MaterialOriented},
    {"risk-taking", HumanStyle::RiskTaking},
    {"simplification", HumanStyle::Simplification},
    {"complication", HumanStyle::Complication},
};

std::string lower(std::string s) {
  for (char& c : s)
    c = char(std::tolower(static_cast<unsigned char>(c)));
  return s;
}

// Style adjustment in internal score units (240 = 100 cp).
int styleBonus(const Position& pos, Move m, HumanStyle style) {
  if (style == HumanStyle::Balanced)
    return 0;
  const PieceType captured = pos.capturedType(m);
  const bool isCapture = captured != NO_PIECE_TYPE;
  const int capValue = isCapture ? PIECE_VALUE[captured] : 0;
  Position after = pos;
  DirtyPieces dp;
  after.doMove(m, dp);
  const bool givesCheck = after.checkers != 0;
  const bool isCastle = move_type(m) == MT_CASTLING;
  switch (style) {
  case HumanStyle::Aggressive:     return (isCapture ? 40 : 0) + (givesCheck ? 30 : 0);
  case HumanStyle::Conservative:   return (isCapture ? 0 : 15) + (isCastle ? 20 : 0);
  case HumanStyle::Positional:     return isCastle ? 25 : 0;
  case HumanStyle::MaterialOriented: return isCapture ? std::min(120, capValue / 3) : 0;
  case HumanStyle::RiskTaking:     return (isCapture ? 30 : 0) + (givesCheck ? 25 : 0);
  case HumanStyle::Simplification: return isCapture ? 25 : 0;
  case HumanStyle::Complication:   return (givesCheck ? 20 : 0) + (isCapture ? -20 : 0);
  default:                         return 0;
  }
}

} // namespace

HumanLikeParams humanLikeParams(HumanSkill skill) {
  for (const auto& r : kSkills)
    if (r.skill == skill)
      return HumanLikeParams{r.maxDepth, r.temperature};
  return HumanLikeParams{3, 200};
}

const char* humanSkillName(HumanSkill skill) {
  for (const auto& r : kSkills)
    if (r.skill == skill)
      return r.name;
  return "casual";
}

const char* humanStyleName(HumanStyle style) {
  for (const auto& r : kStyles)
    if (r.style == style)
      return r.name;
  return "balanced";
}

HumanSkill parseHumanSkill(const std::string& text) {
  const std::string s = lower(text);
  for (const auto& r : kSkills)
    if (s == r.name)
      return r.skill;
  return HumanSkill::Casual;
}

HumanStyle parseHumanStyle(const std::string& text) {
  const std::string s = lower(text);
  for (const auto& r : kStyles)
    if (s == r.name)
      return r.style;
  return HumanStyle::Balanced;
}

Move chooseHumanMove(Position& pos, const std::vector<HumanCandidate>& candidates,
                     const HumanLikeConfig& cfg, uint64_t seed) {
  const HumanLikeParams params = humanLikeParams(cfg.skill);
  const double T = double(std::max(1, params.temperature));

  struct Entry { Move move; double value; };
  std::vector<Entry> entries;

  // Generated legal moves: chooseHumanMove never returns a move outside the
  // legal move generator (isLegal alone only filters king safety).
  MoveList moves;
  getStageMoves(pos, ADD_ALL_MOVES, &moves);
  std::vector<Move> legal;
  for (int i = 0; i < moves.size(); ++i)
    if (pos.isLegal(moves[i].move))
      legal.push_back(moves[i].move);

  for (const auto& c : candidates) {
    if (c.move == MOVE_NONE || std::find(legal.begin(), legal.end(), c.move) == legal.end())
      continue; // never return an illegal move
    entries.push_back({c.move, double(c.score) + double(styleBonus(pos, c.move, cfg.style))});
  }
  if (entries.empty())
    return MOVE_NONE;

  double maxV = entries[0].value;
  for (const auto& e : entries)
    maxV = std::max(maxV, e.value);

  std::vector<double> weights;
  weights.reserve(entries.size());
  double total = 0.0;
  for (const auto& e : entries) {
    const double w = std::exp((e.value - maxV) / T);
    weights.push_back(w);
    total += w;
  }

  // splitmix64: deterministic choice for a given seed.
  uint64_t z = seed + 0x9E3779B97F4A7C15ULL;
  z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ULL;
  z = (z ^ (z >> 27)) * 0x94D049BB133111EBULL;
  z = z ^ (z >> 31);
  const double u = double(z >> 11) * (1.0 / 9007199254740992.0); // [0, 1)

  double acc = 0.0;
  for (size_t i = 0; i < entries.size(); ++i) {
    acc += weights[i] / total;
    if (u < acc)
      return entries[i].move;
  }
  return entries.back().move;
}

} // namespace Tritium
