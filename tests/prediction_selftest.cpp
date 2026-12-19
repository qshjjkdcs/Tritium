// Self-test for the response predictor (M6).
#include "prediction.h"

#include "position.h"
#include "zobrist.h"

#include <cmath>
#include <cstdio>

int main() {
  Zobrist::init();
  Bitboards::init();
  positionInit();

  Position start;
  start.setToFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");

  // Position after 1. e4 (black to move).
  Position afterE4;
  afterE4.setToFen("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1");
  const std::string fen = afterE4.toFenString();

  Tritium::OpponentProfile profile;
  profile.id = "test";
  profile.moves.push_back({"e7e5", fen});
  profile.moves.push_back({"c7c5", fen});
  profile.moves.push_back({"e7e5", fen});

  Tritium::ResponsePredictor predictor;
  const Tritium::ResponsePrediction pred = predictor.predict(profile, afterE4);
  std::printf("observations = %d, moves = %zu\n", pred.observations, pred.moves.size());
  for (const auto& m : pred.moves)
    std::printf("  %s %.4f\n", m.uci.c_str(), m.probability);

  if (pred.observations != 3) { std::printf("FAIL: observations\n"); return 1; }
  if (pred.moves.size() != 2) { std::printf("FAIL: size\n"); return 1; }
  if (pred.moves[0].uci != "e7e5") { std::printf("FAIL: top move\n"); return 1; }
  if (std::fabs(pred.moves[0].probability - 2.0 / 3.0) > 1e-9) { std::printf("FAIL: prob0\n"); return 1; }
  if (std::fabs(pred.moves[1].probability - 1.0 / 3.0) > 1e-9) { std::printf("FAIL: prob1\n"); return 1; }

  // Unseen position -> empty distribution (no fabricated prediction).
  const Tritium::ResponsePrediction none = predictor.predict(profile, start);
  if (none.observations != 0 || !none.moves.empty()) { std::printf("FAIL: unseen position\n"); return 1; }

  std::printf("prediction_selftest: OK\n");
  return 0;
}
