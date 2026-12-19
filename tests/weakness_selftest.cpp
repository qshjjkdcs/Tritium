// Self-test for the SEE-based tactical weakness detector.
#include "weakness.h"

#include "opponent.h"
#include "move.h"
#include "position.h"
#include "zobrist.h"

#include <cstdio>

int main() {
  Zobrist::init();
  Bitboards::init();
  positionInit();

  Tritium::WeaknessDetector detector;

  // Bad capture: black rook d7 takes a pawn d4 defended by white rook d1.
  {
    Position p;
    p.setToFen("4k3/3r4/8/8/3P4/8/8/3RK3 b - - 0 1");
    const Move rxd4 = createMove(SQ_D7, SQ_D4, MT_NORMAL);
    Tritium::Weakness w;
    const bool flagged = detector.analyze(p, rxd4, w);
    std::printf("bad capture flagged = %d\n", flagged ? 1 : 0);
    if (!flagged) { std::printf("FAIL: bad capture not flagged\n"); return 1; }
    if (w.category != Tritium::WeaknessCategory::TacticalBlunder) { std::printf("FAIL: category\n"); return 1; }
    if (move_from(w.move) != SQ_D7 || move_to(w.move) != SQ_D4) { std::printf("FAIL: move\n"); return 1; }
    Tritium::Weakness w2;
    if (Tritium::WeaknessDetector(w.seeLossCp + 1).analyze(p, rxd4, w2)) { std::printf("FAIL: min-loss threshold\n"); return 1; }
    if (!Tritium::WeaknessDetector(w.seeLossCp).analyze(p, rxd4, w2)) { std::printf("FAIL: min-loss boundary\n"); return 1; }
  }

  // Good capture: same, but the pawn d4 is undefended.
  {
    Position p;
    p.setToFen("4k3/3r4/8/8/3P4/8/8/4K3 b - - 0 1");
    const Move rxd4 = createMove(SQ_D7, SQ_D4, MT_NORMAL);
    Tritium::Weakness w;
    const bool flagged = detector.analyze(p, rxd4, w);
    std::printf("good capture flagged = %d\n", flagged ? 1 : 0);
    if (flagged) { std::printf("FAIL: good capture flagged\n"); return 1; }
  }

  // Quiet move: never flagged.
  {
    Position p;
    p.setToFen("4k3/3r4/8/8/3P4/8/8/3RK3 b - - 0 1");
    const Move rd8 = createMove(SQ_D7, SQ_D8, MT_NORMAL);
    Tritium::Weakness w;
    const bool flagged = detector.analyze(p, rd8, w);
    std::printf("quiet move flagged = %d\n", flagged ? 1 : 0);
    if (flagged) { std::printf("FAIL: quiet move flagged\n"); return 1; }
  }

  // analyzeAndRecord persists a detected weakness into an opponent profile.
  {
    Tritium::OpponentProfile profile;
    Position p;
    p.setToFen("4k3/3r4/8/8/3P4/8/8/3RK3 b - - 0 1");
    const Move rxd4 = createMove(SQ_D7, SQ_D4, MT_NORMAL);
    const bool recorded = Tritium::analyzeAndRecord(profile, p, rxd4);
    std::printf("analyzeAndRecord recorded = %d, weaknesses = %zu\n", recorded ? 1 : 0, profile.weaknesses.size());
    if (!recorded || profile.weaknesses.size() != 1) { std::printf("FAIL: analyzeAndRecord\n"); return 1; }
    std::printf("seeLossCp = %d\n", profile.weaknesses[0].seeLossCp);
    if (profile.weaknesses[0].seeLossCp < 300) { std::printf("FAIL: seeLossCp\n"); return 1; }
  }

  // recordOpponentMove records the move and runs weakness analysis.
  {
    Tritium::OpponentProfile profile;
    Position p;
    p.setToFen("4k3/3r4/8/8/3P4/8/8/3RK3 b - - 0 1");
    const Move rxd4 = createMove(SQ_D7, SQ_D4, MT_NORMAL);
    const bool recorded = Tritium::recordOpponentMove(profile, p, rxd4);
    std::printf("recordOpponentMove recorded = %d, moves = %zu, weaknesses = %zu\n",
                recorded ? 1 : 0, profile.moves.size(), profile.weaknesses.size());
    if (!recorded || profile.moves.size() != 1 || profile.moves[0].uci != "d7d4" || profile.weaknesses.size() != 1) {
      std::printf("FAIL: recordOpponentMove\n");
      return 1;
    }
  }

  std::printf("weakness_selftest: OK\n");
  return 0;
}
