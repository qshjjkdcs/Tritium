// Self-test for the active prober (M7 v1).
#include "probe.h"

#include "move.h"
#include "position.h"
#include "zobrist.h"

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

  std::printf("probe_selftest: OK\n");
  return 0;
}
