// Self-test for the response predictor (M6, Laplace-smoothed).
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

  Tritium::ResponsePredictor predictor(0.5, 1.0); // exact alpha formula check at T=1
  const Tritium::ResponsePrediction pred = predictor.predict(profile, afterE4);
  std::printf("observations = %d, moves = %zu\n", pred.observations, pred.moves.size());

  if (pred.observations != 3) { std::printf("FAIL: observations\n"); return 1; }
  if (pred.moves.empty()) { std::printf("FAIL: no moves\n"); return 1; }

  double sum = 0.0;
  for (const auto& m : pred.moves) sum += m.probability;
  if (std::fabs(sum - 1.0) > 1e-9) { std::printf("FAIL: probabilities sum to %.12f\n", sum); return 1; }

  const Tritium::PredictedMove* top = pred.best();
  if (!top || top->uci != "e7e5") { std::printf("FAIL: top move\n"); return 1; }

  const double alpha = 0.5;
  const double expectedTop = (2.0 + alpha) / (3.0 + alpha * double(pred.moves.size()));
  if (std::fabs(top->probability - expectedTop) > 1e-9) { std::printf("FAIL: smoothed probability\n"); return 1; }

  bool foundC5 = false;
  for (const auto& m : pred.moves) {
    if (m.uci == "c7c5") {
      foundC5 = true;
      if (!(m.probability > 0.0 && m.probability < top->probability)) { std::printf("FAIL: c7c5 probability\n"); return 1; }
    }
    if (!(m.probability > 0.0)) { std::printf("FAIL: zero probability for legal move\n"); return 1; }
  }
  if (!foundC5) { std::printf("FAIL: c7c5 missing\n"); return 1; }

  profile.moves.push_back({"e2e4", fen}); // Wrong side to move.
  const auto mixed = predictor.predict(profile, afterE4);
  if (mixed.observations != 3 || !mixed.best() || mixed.best()->probability != top->probability) {
    std::printf("FAIL: illegal move affected distribution\n"); return 1;
  }
  profile.moves = {{"e2e4", fen}};
  const auto invalid = predictor.predict(profile, afterE4);
  if (invalid.observations || invalid.best()) return 1;
  profile.moves = {{"e7e5", fen}};
  for (double alphaValue : {0.0, -1.0, std::nan(""), HUGE_VAL}) {
    const auto fallback = Tritium::ResponsePredictor(alphaValue, 1.0).predict(profile, afterE4);
    if (!fallback.best() || !std::isfinite(fallback.best()->probability)
        || fallback.best()->probability != 1.5 / 11.0) return 1;
  }

  // Unseen position -> empty (no fabricated prediction).
  const Tritium::ResponsePrediction none = predictor.predict(profile, start);
  if (none.observations != 0 || !none.moves.empty() || none.best() != nullptr) { std::printf("FAIL: unseen position\n"); return 1; }

  // Temperature (M6): T>1 sharpens, distribution stays normalised; invalid -> 1.
  profile.moves = {{"e7e5", fen}, {"c7c5", fen}, {"e7e5", fen}};
  const auto plain = Tritium::ResponsePredictor(0.5, 1.0).predict(profile, afterE4);
  const auto warm = Tritium::ResponsePredictor(0.5, 1.1).predict(profile, afterE4);
  double warmSum = 0.0;
  for (const auto& m : warm.moves) warmSum += m.probability;
  if (std::fabs(warmSum - 1.0) > 1e-9) { std::printf("FAIL: temperature sum\n"); return 1; }
  if (!warm.best() || warm.best()->uci != plain.best()->uci) { std::printf("FAIL: temperature order\n"); return 1; }
  if (!(warm.best()->probability > plain.best()->probability)) { std::printf("FAIL: temperature sharpening\n"); return 1; }
  for (double badT : {0.0, -1.0, std::nan(""), HUGE_VAL}) {
    const auto fb = Tritium::ResponsePredictor(0.5, badT).predict(profile, afterE4);
    if (!fb.best() || fb.best()->probability != plain.best()->probability) { std::printf("FAIL: temperature fallback\n"); return 1; }
  }

  // Very large finite exponents used to turn every weight into zero.
  for (double exponent : {1.0, 1.1, 10000.0, 1e300}) {
    for (double smoothing : {1e-300, 0.5, 1e300}) {
      const auto r = Tritium::ResponsePredictor(smoothing, exponent).predict(profile, afterE4);
      double sum = 0;
      for (const auto& m : r.moves) {
        if (!(m.probability > 0 && m.probability <= 1)) return 1;
        sum += m.probability;
      }
      if (std::fabs(sum - 1.0) > 1e-12) return 1;
    }
  }

  // Position-key normalization: move counters do not affect matching.
  {
    Tritium::OpponentProfile pr;
    pr.id = "key";
    pr.moves.push_back({"e7e5", "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 5 20"});
    const auto keyed = Tritium::ResponsePredictor().predict(pr, afterE4);
    if (!keyed.best() || keyed.best()->uci != "e7e5") { std::printf("FAIL: position key normalization\n"); return 1; }
  }
  std::printf("prediction_selftest: OK\n");
  return 0;
}
