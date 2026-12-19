// Self-test for the optional human-like playing mode (M9).
#include "humanlike.h"

#include "opponent.h" // moveToUci
#include "movegen.h"
#include "position.h"
#include "zobrist.h"

#include <cstdio>
#include <string>
#include <vector>

int main() {
  Zobrist::init();
  Bitboards::init();
  positionInit();

  using namespace Tritium;

  const auto beginner = humanLikeParams(HumanSkill::Beginner);
  const auto master = humanLikeParams(HumanSkill::Master);
  if (!(beginner.maxDepth < master.maxDepth) || !(beginner.temperature > master.temperature)) {
    std::printf("FAIL: skill parameters not monotonic\n");
    return 1;
  }
  if (parseHumanSkill("Expert") != HumanSkill::Expert) { std::printf("FAIL: skill parse\n"); return 1; }
  if (parseHumanStyle("aggressive") != HumanStyle::Aggressive) { std::printf("FAIL: style parse\n"); return 1; }
  if (parseHumanSkill("nonsense") != HumanSkill::Casual) { std::printf("FAIL: skill default\n"); return 1; }
  if (std::string(humanSkillName(HumanSkill::Master)) != "master") { std::printf("FAIL: skill name\n"); return 1; }

  Position pos;
  pos.setToFen("rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2");
  const Move exd5 = createMove(SQ_E4, SQ_D5, MT_NORMAL);
  const Move nf3 = createMove(SQ_G1, SQ_F3, MT_NORMAL);
  const std::vector<HumanCandidate> cands = {{nf3, 0}, {exd5, 0}};

  HumanLikeConfig cfg;
  cfg.enabled = true;
  cfg.skill = HumanSkill::Master;
  cfg.style = HumanStyle::Aggressive;
  const Move picked = chooseHumanMove(pos, cands, cfg, 1);
  std::printf("aggressive picked %s\n", moveToUci(picked).c_str());
  if (picked != exd5) { std::printf("FAIL: aggressive capture preference\n"); return 1; }
  if (chooseHumanMove(pos, cands, cfg, 1) != picked) { std::printf("FAIL: not deterministic\n"); return 1; }

  cfg.style = HumanStyle::Balanced;
  const Move balanced = chooseHumanMove(pos, cands, cfg, 1);
  if (balanced != exd5 && balanced != nf3) { std::printf("FAIL: balanced chose unknown move\n"); return 1; }

  if (chooseHumanMove(pos, {}, cfg, 1) != MOVE_NONE) { std::printf("FAIL: empty candidates\n"); return 1; }
  const Move illegal = createMove(SQ_G1, SQ_G5, MT_NORMAL);
  if (chooseHumanMove(pos, {{illegal, 0}}, cfg, 1) != MOVE_NONE) {
    std::printf("FAIL: illegal candidate not rejected\n");
    return 1;
  }

  // Calibration sanity: with the same candidates, lower skill should on
  // average choose lower-scoring moves (deterministic across seeds).
  {
    Position start;
    start.setToFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
    MoveList ml;
    getStageMoves(start, ADD_ALL_MOVES, &ml);
    std::vector<HumanCandidate> five;
    for (int i = 0; i < ml.size() && five.size() < 5; ++i)
      if (start.isLegal(ml[i].move))
        five.push_back({ml[i].move, Score(200 - 50 * int(five.size()))});

    double means[6] = {};
    for (int si = 0; si < 6; ++si) {
      HumanLikeConfig c;
      c.enabled = true;
      c.style = HumanStyle::Balanced;
      c.skill = HumanSkill(si);
      double sum = 0.0;
      for (uint64_t seed = 1; seed <= 300; ++seed) {
        const Move m = chooseHumanMove(start, five, c, seed);
        for (const auto& e : five)
          if (e.move == m) sum += e.score;
      }
      means[si] = sum / 300.0;
      std::printf("skill %d mean chosen score %.1f\n", si, means[si]);
    }
    for (int si = 0; si < 5; ++si)
      if (!(means[si] < means[si + 1])) { std::printf("FAIL: calibration not monotonic\n"); return 1; }
  }

  std::printf("humanlike_selftest: OK\n");
  return 0;
}
