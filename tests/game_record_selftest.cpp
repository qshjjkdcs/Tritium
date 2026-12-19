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

  {
    Tritium::OpponentProfile p;
    const std::string start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    if (Tritium::recordOpponentGame(p, start, WHITE, {"e2e4", "e7e3"}) != -1
        || p.games || !p.moves.empty() || !p.weaknesses.empty()) {
      std::printf("FAIL: illegal replay changed profile\n"); return 1;
    }
    if (Tritium::recordOpponentGame(p, start, BLACK,
        {"e2e4", "a7a6", "e4e5", "d7d5", "e5d6", "c7d6"}) < 0
        || p.moves.size() != 3 || p.moves.back().fen.find("3p") != std::string::npos
        || p.moves.back().fen.find("p2P4/8/") == std::string::npos) {
      std::printf("FAIL: en passant replay\n"); return 1;
    }
  }

  {
    Tritium::OpponentProfile profile;
    profile.games = 5;
    const std::string broken = "4k3/8/8/8/8/8/8/4K3 w K - 0 1";
    if (Tritium::recordOpponentGame(profile, broken, WHITE, {"e1g1"}) != -1
        || Tritium::recordOpponentGame(profile, "", WHITE, {}) != -1
        || profile.games != 5 || !profile.moves.empty() || !profile.weaknesses.empty())
      return 1;
    Position pos;
    if (!tryLoadFen(pos, "4k3/8/8/8/8/8/8/4K3 b - - 000000000012")
        || pos.halfMoveClock != 12 || pos.gamePly != 1) return 1;
    // FEN permits the target of a double push even with no available capture.
    if (Tritium::recordOpponentGame(profile, "  4k3/8/8/3p4/8/8/8/4K3  w - d6  ",
                                    WHITE, {"e1e2"}) != 0 || profile.moves.size() != 1)
      return 1;
    const auto m = Tritium::evaluatePredictor(Tritium::ResponsePredictor(), profile,
        {{"e1g1", broken}, {"e1e2", "bad"}, profile.moves.front()});
    if (m.invalidPositions != 2 || m.positions != 1 || m.top1Hits != 1) return 1;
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
