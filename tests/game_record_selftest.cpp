// Self-test for game recording and prediction evaluation (M5/M6 pipeline).
#include "game_record.h"

#include "position.h"
#include "zobrist.h"

#include <cmath>
#include <cstdio>
#include <string>
#include <vector>

int main() {
  Zobrist::init();
  Bitboards::init();
  positionInit();

  // 1) Record a game segment where the opponent blunders a rook for a pawn.
  {
    Tritium::OpponentProfile profile;
    const std::string startFen = "4k3/3r4/8/8/3P4/8/8/3RK3 b - - 0 1";
    const std::vector<std::string> moves = {"d7d4"};
    const int w = Tritium::recordOpponentGame(profile, startFen, BLACK, moves);
    std::printf("recorded game: moves=%zu weaknesses=%zu games=%d\n",
                profile.moves.size(), profile.weaknesses.size(), profile.games);
    if (w != 1 || profile.moves.size() != 1 || profile.weaknesses.size() != 1 || profile.games != 1) {
      std::printf("FAIL: recordOpponentGame\n");
      return 1;
    }
    if (profile.moves[0].uci != "d7d4") { std::printf("FAIL: move uci\n"); return 1; }
  }

  // 2) evaluatePredictor on the after-1.e4 distribution.
  {
    Position afterE4;
    afterE4.setToFen("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1");
    const std::string fen = afterE4.toFenString();

    Tritium::OpponentProfile profile;
    profile.moves.push_back({"e7e5", fen});
    profile.moves.push_back({"c7c5", fen});
    profile.moves.push_back({"e7e5", fen});

    Tritium::ResponsePredictor predictor;
    const Tritium::ResponsePrediction pred = predictor.predict(profile, afterE4);

    const std::vector<Tritium::RecordedMove> observed = {{"e7e5", fen}};
    const Tritium::PredictionMetrics m = Tritium::evaluatePredictor(predictor, profile, observed);
    std::printf("prediction metrics: positions=%d top1Hits=%d logLoss=%.6f\n",
                m.positions, m.top1Hits, m.logLoss);
    if (m.positions != 1 || m.top1Hits != 1) { std::printf("FAIL: metrics counts\n"); return 1; }
    const double expected = -std::log(pred.best()->probability);
    if (std::fabs(m.logLoss - expected) > 1e-9) { std::printf("FAIL: logLoss\n"); return 1; }
  }

  std::printf("game_record_selftest: OK\n");
  return 0;
}
