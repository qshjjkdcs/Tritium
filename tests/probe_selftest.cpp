// Self-test for the active prober (M7 v1).
#include "probe.h"

#include "move.h"
#include "position.h"
#include "zobrist.h"

#include <climits>
#include <cstdio>
#include <vector>

int main() {
  Zobrist::init();
  Bitboards::init();
  positionInit();

  // Weakness recorded at this position (black to move).
  Tritium::OpponentProfile profile;
  Tritium::Weakness w;
  w.fen = "4k3/3r4/8/8/3P4/8/8/3RK3 b - - 0 1";
  w.move = createMove(SQ_D7, SQ_D4, MT_NORMAL);
  w.category = Tritium::WeaknessCategory::TacticalBlunder;
  w.seeLossCp = 500;
  profile.weaknesses.push_back(w);

  // Root: white to move; Rd3-d1 reaches the recorded weakness position.
  Position root;
  root.setToFen("4k3/3r4/8/8/3P4/3R4/8/4K3 w - - 0 1");

  const Move rd1 = createMove(SQ_D3, SQ_D1, MT_NORMAL);
  const Move rd2 = createMove(SQ_D3, SQ_D2, MT_NORMAL);

  Tritium::ActiveProber prober(30);
  {
    std::vector<Tritium::ProbeCandidate> cands = {{rd2, 100}, {rd1, 95}};
    const Tritium::ProbeChoice ch = prober.select(root, cands, profile);
    std::printf("probe move %s value %.0f isProbe %d\n", Tritium::moveToUci(ch.move).c_str(),
                ch.probeValue, ch.isProbe ? 1 : 0);
    if (!ch.isProbe || ch.move != rd1) { std::printf("FAIL: probe selection\n"); return 1; }
  }
  {
    const auto same = prober.select(root, {{rd1, 100}, {rd2, 95}}, profile);
    const auto tie = prober.select(root, {{rd2, 100}, {rd1, 100}}, profile);
    const auto lower = prober.select(root, {{rd2, 100}, {rd1, 95}}, profile);
    if (!same.isProbe || same.changedMove() || same.baseline != rd1 || same.objectiveCost
        || !tie.changedMove() || tie.baseline != rd2 || tie.objectiveCost
        || !lower.changedMove() || lower.objectiveCost != 5) {
      std::printf("FAIL: probe decision audit\n");
      return 1;
    }
  }
  {
    // Out-of-margin candidate is not a safe probe -> falls back to best score.
    std::vector<Tritium::ProbeCandidate> cands = {{rd2, 100}, {rd1, 0}};
    const Tritium::ProbeChoice ch = prober.select(root, cands, profile);
    if (ch.isProbe || ch.move != rd2) { std::printf("FAIL: margin fallback\n"); return 1; }
  }
  {
    // positionKey ignores the move counters.
    if (Tritium::positionKey(w.fen) != "4k3/3r4/8/8/3P4/8/8/3RK3 b - -") {
      std::printf("FAIL: positionKey\n");
      return 1;
    }
  }

  {
    const Score win = SCORE_TB_WIN_IN_MAX_PLY;
    const Score loss = SCORE_TB_LOSS_IN_MAX_PLY;
    for (const Score best : {win, loss + 1, SCORE_MATE - 1, loss}) {
      const auto ch = prober.select(root, {{rd2, best}, {rd1, best - 1}}, profile);
      if (ch.move != rd2 || ch.isProbe) {
        std::printf("FAIL: probe crossed forced score boundary at %d\n", best);
        return 1;
      }
    }
    const Move diagonal = createMove(SQ_D3, SQ_C2, MT_NORMAL);
    const auto ch = prober.select(root, {{rd1, SCORE_NONE}, {diagonal, 900}, {rd2, 10}}, profile);
    if (ch.move != rd2 || ch.isProbe) return 1;
    if (prober.select(root, {{MOVE_NONE, 100}, {rd1, -SCORE_INFINITE}}, profile).move != MOVE_NONE)
      return 1;
    if (prober.select(root, {{rd2, 0}, {rd1, -30}}, profile).move != rd1) return 1;
    if (Tritium::ActiveProber(INT_MAX).select(root, {{rd2, -50}, {rd1, -60}}, profile).move != rd1)
      return 1;
  }

  std::printf("probe_selftest: OK\n");
  return 0;
}
