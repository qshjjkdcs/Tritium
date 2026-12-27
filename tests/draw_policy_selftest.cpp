// Draw-policy verification (M2): 50-move boundary, checkmate precedence,
// repetition key equality and clock reset on pawn moves.
#include "move.h"
#include "position.h"
#include "zobrist.h"

#include <cstdio>

int main() {
  Zobrist::init();
  Bitboards::init();
  positionInit();

  Position p;
  p.setToFen("4k3/8/8/8/8/8/8/4K3 w - - 99 60");
  if (p.is50mrDraw()) { std::printf("FAIL: 99 not draw\n"); return 1; }
  p.setToFen("4k3/8/8/8/8/8/8/4K3 w - - 100 60");
  if (!p.is50mrDraw()) { std::printf("FAIL: 100 is draw\n"); return 1; }

  // Checkmate takes precedence over the 50-move draw.
  Position m;
  m.setToFen("7k/6Q1/6K1/8/8/8/8/8 b - - 100 90");
  if (m.is50mrDraw()) { std::printf("FAIL: checkmate counted as 50mr draw\n"); return 1; }

  // Repetition: the same position reached again has the same Zobrist key.
  Position a;
  a.setToFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
  const Key k0 = a.key;
  const Move moves[4] = {
      createMove(SQ_G1, SQ_F3, MT_NORMAL), createMove(SQ_G8, SQ_F6, MT_NORMAL),
      createMove(SQ_F3, SQ_G1, MT_NORMAL), createMove(SQ_F6, SQ_G8, MT_NORMAL),
  };
  for (Move mv : moves) {
    DirtyPieces dp;
    a.doMove(mv, dp);
  }
  if (a.key != k0) { std::printf("FAIL: repetition key\n"); return 1; }
  if (a.halfMoveClock != 4) { std::printf("FAIL: halfmove clock after knights\n"); return 1; }

  // Only a legal en passant capture distinguishes a repetition position.
  struct EpCase { const char* before; const char* after; bool white; bool legal; };
  const EpCase cases[] = {
    // File pin, horizontal discovery and mirrored pin.
    {"k3r3/3p4/8/4P3/8/8/8/4K3", "k3r3/8/8/3pP3/8/8/8/4K3", true, false},
    {"k7/3p4/8/r3P2K/8/8/8/8", "k7/8/8/r2pP2K/8/8/8/8", true, false},
    {"4k3/8/8/8/4p3/8/3P4/K3R3", "4k3/8/8/8/3Pp3/8/8/K3R3", false, false},
    // Second pawn is free, or en passant removes a checking pawn.
    {"k1r5/3p4/8/2P1P3/8/8/8/2K5", "k1r5/8/8/2PpP3/8/8/8/2K5", true, true},
    {"k7/3p4/8/4P3/4K3/8/8/8", "k7/8/8/3pP3/4K3/8/8/8", true, true},
  };
  for (const auto& c : cases) {
    Position played, loaded, absent;
    const std::string fen = std::string(c.after) + (c.white ? " w - " : " b - ");
    played.setToFen(std::string(c.before) + (c.white ? " b - - 0 1" : " w - - 0 1"));
    DirtyPieces dp;
    played.doMove(c.white ? createMove(SQ_D7, SQ_D5, MT_NORMAL)
                          : createMove(SQ_D2, SQ_D4, MT_NORMAL), dp);
    loaded.setToFen(fen + (c.white ? "d6 0 2" : "d3 0 1"));
    absent.setToFen(fen + "- 0 3");
    if (played.key != loaded.key || (loaded.key != absent.key) != c.legal
        || played.epSquare != loaded.epSquare || (loaded.epSquare != SQ_NONE) != c.legal) {
      std::printf("FAIL: en passant repetition %s\n", c.after);
      return 1;
    }
  }

  // A pawn move resets the half-move clock.
  Position b;
  b.setToFen("4k3/8/8/8/8/8/4P3/4K3 w - - 37 60");
  {
    DirtyPieces dp;
    b.doMove(createMove(SQ_E2, SQ_E4, MT_NORMAL), dp);
  }
  if (b.halfMoveClock != 0) { std::printf("FAIL: pawn move did not reset clock\n"); return 1; }

  std::printf("draw_policy_selftest: OK\n");
  return 0;
}
