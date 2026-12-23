// Regression test for capture-history victim classification.
// En-passant moves leave their destination square empty, so reading
// piece_type(board[move_to(move)]) returned NO_PIECE_TYPE instead of PAWN and
// indexed the wrong capture-history bucket.
#include "position.h"
#include "move_prior.h"
#include "uci.h"
#include "zobrist.h"
#include <cstdio>
#include <string>

static bool check(const char* fen, const char* text, bool expectEnPassant) {
  Position pos;
  pos.setToFen(fen);
  std::string uci = text;
  Move move = UCI::stringToMove(pos, uci);
  if (move == MOVE_NONE || !pos.isLegal(move)) {
    std::printf("FAIL %s: not a legal move\n", text);
    return false;
  }
  if ((move_type(move) == MT_EN_PASSANT) != expectEnPassant) {
    std::printf("FAIL %s: move type %d\n", text, int(move_type(move)));
    return false;
  }
  if (pos.capturedType(move) != PAWN) {
    std::printf("FAIL %s: victim type %d, expected PAWN=%d\n", text,
                int(pos.capturedType(move)), int(PAWN));
    return false;
  }
  if (pos.isQuiet(move)) {
    std::printf("FAIL %s: capture classified as quiet\n", text);
    return false;
  }
  std::printf("ok %s: victim PAWN\n", text);
  return true;
}

static bool checkSee(const char* fen, const char* text, int threshold, bool expected) {
  Position pos;
  pos.setToFen(fen);
  std::string uci = text;
  Move move = UCI::stringToMove(pos, uci);
  if (move == MOVE_NONE) {
    std::printf("FAIL %s: not a legal SEE move\n", text);
    return false;
  }
  const bool got = pos.seeGe(move, threshold);
  if (got != expected) {
    std::printf("FAIL SEE %s threshold %d: got %d\n", text, threshold, int(got));
    return false;
  }
  std::printf("ok SEE %s threshold %d: %d\n", text, threshold, int(got));
  return true;
}

int main() {
  Zobrist::init();
  Bitboards::init();
  positionInit();
  bool ok = true;
  // White e5xd6 en passant after ...d7-d5.
  ok &= check("rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3",
              "e5d6", true);
  // The ordinary pawn capture in the adjacent position must still work.
  ok &= check("rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2",
              "e4d5", false);
  {
    Position pos;
    pos.setToFen("rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3");
    Tritium::HeuristicMovePrior prior;
    const auto entries = prior.prior(pos);
    if (entries.empty() || UCI::moveToString(entries.front().move) != "e5d6") {
      std::printf("FAIL: en-passant capture not top prior\n");
      ok = false;
    } else {
      std::printf("ok en-passant capture weighted as top prior\n");
    }
  }
  if (!ok) return 1;
  // A free en-passant pawn is worth capturing at +50; a rook defending d6
  // after the capture makes that exchange bad at the same threshold.
  ok &= checkSee("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 3", "e5d6", 50, true);
  ok &= checkSee("3rk3/8/8/3pP3/8/8/8/4K3 w - d6 0 3", "e5d6", 50, false);
  {
    // FEN may carry an en-passant target even when no enemy pawn occupies the
    // capture square. No move may be generated in that case.
    Position pos;
    pos.setToFen("4k3/8/8/4P3/8/8/8/4K3 w - d6 0 1");
    std::string text = "e5d6";
    if (UCI::stringToMove(pos, text) != MOVE_NONE) {
      std::printf("FAIL: phantom en passant generated without captured pawn\n");
      ok = false;
    } else {
      std::printf("ok phantom en passant rejected\n");
    }
  }
  if (!ok) return 1;
  std::printf("captured_type_selftest: OK\n");
  return 0;
}
