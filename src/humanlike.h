#pragma once

#include "types.h"

#include <cstdint>
#include <string>
#include <vector>

struct Position;

namespace Tritium {

// M9: optional human-like playing mode (offline / training / education).
// Independent from opponent exploitation; fair-play rules apply (no
// anti-detection timing, no concealment, no impersonation).
enum class HumanSkill { Beginner, Casual, Intermediate, AdvancedClub, Expert, Master };
enum class HumanStyle {
  Balanced, Aggressive, Conservative, Positional,
  MaterialOriented, RiskTaking, Simplification, Complication
};

struct HumanLikeConfig {
  bool enabled = false;
  HumanSkill skill = HumanSkill::Casual;
  HumanStyle style = HumanStyle::Balanced;
};

struct HumanLikeParams {
  int maxDepth;    // calculation horizon cap (search depth)
  int temperature; // softmax temperature in internal score units (240 = 100 cp)
};

HumanLikeParams humanLikeParams(HumanSkill skill);
const char* humanSkillName(HumanSkill skill);
const char* humanStyleName(HumanStyle style);
HumanSkill parseHumanSkill(const std::string& text);
HumanStyle parseHumanStyle(const std::string& text);

// A candidate move with its side-to-move-perspective search score.
struct HumanCandidate {
  Move move;
  Score score;
};

// Choose a move the way a human-like player might: a skill-limited softmax
// over the candidate scores plus style tendencies (captures, checks,
// simplification, ...). Deterministic for a given seed. Never returns an
// illegal move; returns MOVE_NONE only when no candidate is legal.
Move chooseHumanMove(Position& pos, const std::vector<HumanCandidate>& candidates,
                     const HumanLikeConfig& cfg, uint64_t seed);

} // namespace Tritium
