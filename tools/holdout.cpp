// Offline M6 evaluator. Each invocation represents one isolated opponent.
// Input is chronological, one game per line: train|test game_id w|b uci...
#include "game_record.h"
#include "probe.h"
#include <cstdlib>
#include "reply_mixture.h"
#include "movegen.h"
#include "position.h"

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <iomanip>
#include <iostream>
#include <numeric>
#include <set>
#include <sstream>
#include <unordered_map>
#include <utility>

namespace {
using namespace Tritium;
double holdoutAlpha() {
  const char* e = std::getenv("TRITIUM_HOLDOUT_ALPHA");
  return e ? std::atof(e) : 0.5;
}
double holdoutTemp() {
  const char* e = std::getenv("TRITIUM_HOLDOUT_TEMP");
  return e ? std::atof(e) : 1.1;
}
using Clock = std::chrono::steady_clock;
constexpr char Start[] = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

double micros(Clock::time_point start) {
  return std::chrono::duration<double, std::micro>(Clock::now() - start).count();
}

struct Bin {
  size_t count = 0, hits = 0;
  double confidence = 0;
};

struct Metrics {
  size_t n = 0, hits = 0;
  double loss = 0, brier = 0;
  std::array<Bin, 10> bins{};

  bool add(const std::vector<PredictedMove>& moves, const std::string& actual,
           const std::set<std::string>& legal) {
    auto remaining = legal;
    double mass = 0, truth = 0;
    for (const auto& m : moves) {
      if (!remaining.erase(m.uci) || !(m.probability > 0 && m.probability <= 1)
          || m.probability > moves.front().probability) return false;
      mass += m.probability;
      if (m.uci == actual) truth = m.probability;
      const double error = m.probability - (m.uci == actual);
      brier += error * error;
    }
    if (!remaining.empty() || std::abs(mass - 1) > 1e-9 || !truth) return false;
    ++n;
    loss -= std::log(truth);
    const auto& top = moves.front();
    const bool hit = top.uci == actual;
    hits += hit;
    Bin& bin = bins[std::min(9, int(top.probability * 10))];
    ++bin.count;
    bin.hits += hit;
    bin.confidence += top.probability;
    return true;
  }

  void print() const {
    double gap = 0;
    for (const auto& b : bins) gap += std::abs(double(b.hits) - b.confidence);
    std::cout << "{\"top1\":" << double(hits)/n << ",\"logLoss\":" << loss/n
              << ",\"brier\":" << brier/n << ",\"ece\":" << gap/n << ",\"bins\":[";
    for (size_t i = 0; i < bins.size(); ++i) {
      const auto& b = bins[i];
      if (i) std::cout << ',';
      std::cout << '[' << b.count << ',' << b.hits << ',' << b.confidence << ']';
    }
    std::cout << "]}";
  }
};

struct Times {
  std::vector<double> us;
  void print() {
    std::sort(us.begin(), us.end());
    const size_t n = us.size();
    std::cout << "{\"mean\":" << std::accumulate(us.begin(), us.end(), 0.0)/n
              << ",\"median\":" << (us[(n-1)/2] + us[n/2])/2
              << ",\"p95\":" << us[size_t(std::ceil(0.95*n))-1] << '}';
  }
};

std::set<std::string> legalMoves(const Position& pos) {
  MoveList all;
  getStageMoves(pos, ADD_ALL_MOVES, &all);
  std::set<std::string> legal;
  for (int i = 0; i < all.size(); ++i)
    if (pos.isLegal(all[i].move)) legal.insert(moveToUci(all[i].move));
  return legal;
}

std::vector<PredictedMove> uniformPrior(const std::set<std::string>& legal) {
  std::vector<PredictedMove> result;
  result.reserve(legal.size());
  for (const auto& uci : legal) result.push_back({uci, 1.0 / legal.size()});
  return result;
}

// A separate predict-then-update arm. Never change the frozen holdout.
struct Online {
  struct Monitor {
    size_t flaggedContexts = 0, firstDecision = 0;

    void observe(double& evidence, double ratio, size_t decision) {
      // Latch the first crossing. Clipping requires at least three decisions.
      if (evidence >= 4.0) return;
      evidence = std::max(0.0, evidence + std::clamp(ratio, -1.5, 1.5));
      if (evidence >= 4.0) {
        ++flaggedContexts;
        if (!firstDecision) firstDecision = decision;
      }
    }

    void print(size_t eligible) const {
      std::cout << "{\"eligible\":" << eligible << ",\"flaggedContexts\":"
                << flaggedContexts << ",\"firstDecision\":";
      if (firstDecision) std::cout << firstDecision;
      else std::cout << "null";
      std::cout << '}';
    }
  };
  struct Context {
    OpponentProfile history;
    ReplyMixture mixture;
    double evidence = 0, guardedEvidence = 0;
  };
  std::unordered_map<std::string, Context> contexts;
  Metrics expanding, challenger;
  Times expandingUs, mixtureUs, updateUs, driftUs;
  Monitor drift, guardedDrift;
  size_t eligible = 0;
  size_t covered = 0;

  void learn(const RecordedMove& sample, size_t legal) {
    auto& state = contexts[positionKey(sample.fen)];
    state.mixture.observe(sample.uci, legal);
    state.history.moves.push_back(sample);
  }

  void checkDrift(const RecordedMove& sample, size_t legal) {
    const auto it = contexts.find(positionKey(sample.fen));
    if (it == contexts.end()) return;
    auto& state = it->second;
    double logRatio, guarded;
    if (!state.mixture.recentEvidence(sample.uci, legal, logRatio, guarded)) return;
    ++eligible;
    drift.observe(state.evidence, logRatio, expanding.n);
    guardedDrift.observe(state.guardedEvidence, guarded, expanding.n);
  }

  bool score(const RecordedMove& sample, const Position& pos,
             const std::set<std::string>& legal) {
    ResponsePrediction current;
    std::vector<PredictedMove> mixed;
    auto baseline = [&] {
      const auto start = Clock::now();
      const auto it = contexts.find(positionKey(pos.toFenString()));
      if (it != contexts.end()) current = ResponsePredictor(holdoutAlpha(), holdoutTemp()).predict(it->second.history, pos);
      if (!current.best()) current.moves = uniformPrior(legalMoves(pos));
      expandingUs.us.push_back(micros(start));
    };
    auto forecast = [&] {
      const auto start = Clock::now();
      const auto it = contexts.find(positionKey(pos.toFenString()));
      auto prior = uniformPrior(legalMoves(pos));
      mixed = it == contexts.end() ? std::move(prior) : it->second.mixture.predict(std::move(prior));
      mixtureUs.us.push_back(micros(start));
    };
    if (expanding.n % 2) { baseline(); forecast(); }
    else { forecast(); baseline(); }
    if (current.observations) ++covered;
    if (!expanding.add(current.moves, sample.uci, legal)
        || !challenger.add(mixed, sample.uci, legal)) return false;
    const auto monitorStart = Clock::now();
    checkDrift(sample, legal.size());
    driftUs.us.push_back(micros(monitorStart));
    const auto start = Clock::now();
    learn(sample, legal.size());
    updateUs.us.push_back(micros(start));
    return true;
  }

  void print() {
    std::cout << ",\"online\":{\"covered\":" << covered << ",\"contexts\":" << contexts.size()
              << ",\"expanding\":";
    expanding.print();
    std::cout << ",\"mixture\":";
    challenger.print();
    std::cout << ",\"expandingUs\":";
    expandingUs.print();
    std::cout << ",\"mixtureUs\":";
    mixtureUs.print();
    std::cout << ",\"updateUs\":";
    updateUs.print();
    std::cout << ",\"driftUs\":";
    driftUs.print();
    std::cout << ",\"drift\":";
    drift.print(eligible);
    std::cout << ",\"guardedDrift\":";
    guardedDrift.print(eligible);
    std::cout << '}';
  }
};

// Shadow snapshot: use the same predictor on only the matching FEN bucket.
// The index belongs to this frozen split and never receives test moves.
struct Evaluation {
  OpponentProfile training;
  std::unordered_map<std::string, OpponentProfile> index;
  static double alphaFromEnv() {
    const char* e = std::getenv("TRITIUM_HOLDOUT_ALPHA");
    return e ? std::atof(e) : 0.5;
  }
  static double tempFromEnv() {
    const char* e = std::getenv("TRITIUM_HOLDOUT_TEMP");
    return e ? std::atof(e) : 1.1;
  }
  ResponsePredictor predictor = ResponsePredictor(alphaFromEnv(), tempFromEnv());
  Metrics uniform, adaptive;
  Times scan, indexed;
  size_t covered = 0;
  double buildUs = 0;

  void freeze() {
    const auto begin = Clock::now();
    for (const auto& m : training.moves) index[positionKey(m.fen)].moves.push_back(m);
    buildUs = micros(begin);
  }

  // Private study stream. No moves, identifiers or positions in the output.
  // Fixed baseline bypasses all experimental calibration environment hooks.
  bool forecast(const RecordedMove& sample, size_t game, std::ostream& out) const {
    Position pos;
    pos.setToFen(sample.fen);
    const auto legal = legalMoves(pos);
    const auto it = index.find(positionKey(sample.fen));
    ResponsePrediction prediction;
    if (it != index.end())
      prediction = ResponsePredictor(0.5, 1.1).predict(it->second, pos);
    const bool matched = prediction.observations > 0;
    if (!matched) prediction.moves = uniformPrior(legal);
    Metrics check;
    if (!check.add(prediction.moves, sample.uci, legal)) return false;
    out << '[' << game << ',' << matched << ',' << (sample.uci == *legal.begin())
        << ',' << check.hits << ',' << std::setprecision(17);
    size_t truth = 0;
    for (size_t i = 0; i < prediction.moves.size(); ++i)
      if (prediction.moves[i].uci == sample.uci) truth = i;
    out << truth << ",[";
    for (size_t i = 0; i < prediction.moves.size(); ++i) {
      if (i) out << ',';
      out << prediction.moves[i].probability;
    }
    out << "]]\n";
    return bool(out);
  }

  bool evaluate(const RecordedMove& record, Online* online) {
    Position pos;
    pos.setToFen(record.fen); // generated by legal replay only
    const auto legal = legalMoves(pos);
    if (!legal.count(record.uci)) return false;
    const auto prior = uniformPrior(legal);

    ResponsePrediction original, shadow;
    auto runScan = [&] {
      const auto begin = Clock::now();
      original = predictor.predict(training, pos);
      scan.us.push_back(micros(begin));
    };
    auto runIndex = [&] {
      const auto begin = Clock::now();
      const auto it = index.find(positionKey(pos.toFenString()));
      if (it != index.end()) shadow = predictor.predict(it->second, pos);
      indexed.us.push_back(micros(begin));
    };
    if (adaptive.n % 2) { runScan(); runIndex(); }
    else { runIndex(); runScan(); }

    if (original.observations != shadow.observations || original.moves.size() != shadow.moves.size())
      return false;
    for (size_t i = 0; i < original.moves.size(); ++i)
      if (original.moves[i].uci != shadow.moves[i].uci ||
          original.moves[i].probability != shadow.moves[i].probability) return false;
    if (original.best()) ++covered;
    std::vector<PredictedMove> calib = original.moves;
    const char* calEnv = std::getenv("TRITIUM_HOLDOUT_CALIB");
    if (calEnv && original.best()) {
      double a = 1.0, b = 0.0;
      if (std::sscanf(calEnv, "%lf,%lf", &a, &b) == 2) {
        double sum = 0.0;
        for (auto& m : calib) {
          const double p = std::min(1.0 - 1e-9, std::max(1e-9, m.probability));
          const double z = a * std::log(p / (1.0 - p)) + b;
          m.probability = 1.0 / (1.0 + std::exp(-z));
          sum += m.probability;
        }
        if (sum > 0.0) for (auto& m : calib) m.probability /= sum;
      }
    }
    const char* binsEnv = std::getenv("TRITIUM_HOLDOUT_CALIB_BINS");
    if (binsEnv && original.best() && !calib.empty()) {
      double rates[10];
      int n = 0;
      const char* p = binsEnv;
      while (n < 10) {
        char* end = nullptr;
        const double v = std::strtod(p, &end);
        if (end == p) break;
        rates[n++] = v;
        p = end;
        if (*p == ',') ++p;
      }
      if (n == 10) {
        double sum = 0.0;
        for (auto& m : calib) {
          const int bin = std::min(9, std::max(0, int(m.probability * 10.0)));
          m.probability = rates[bin];
          sum += m.probability;
        }
        if (sum > 0.0) for (auto& m : calib) m.probability /= sum;
      }
    }
    return uniform.add(prior, record.uci, legal)
        && adaptive.add(original.best() ? calib : prior, record.uci, legal)
        && (!online || online->score(record, pos, legal));
  }
};
} // namespace

int main(int argc, char** argv) {
  const bool forecasts = argc == 2 && std::string(argv[1]) == "--forecasts";
  if (argc > 2 || (argc == 2 && !forecasts && std::string(argv[1]) != "--online")) {
    std::cerr << "Usage: holdout [--online | --forecasts]\n";
    return 1;
  }
  Online stream;
  const bool online = argc == 2 && !forecasts;
  std::ostringstream rows;
  Zobrist::init();
  Bitboards::init();
  positionInit();
  Evaluation eval;
  std::set<std::string> ids;
  std::string line;
  size_t row = 0, tests = 0;
  while (std::getline(std::cin, line)) {
    ++row;
    std::istringstream input(line);
    std::string split, id, side, move;
    if (!(input >> split) || split[0] == '#') continue;
    if (!(input >> id >> side) || !ids.insert(id).second || (side != "w" && side != "b")
        || (split != "train" && split != "test") || (tests && split == "train")) {
      std::cerr << "Invalid split, duplicate id or invalid color at row " << row << '\n';
      return 1;
    }
    std::vector<std::string> moves;
    while (input >> move) moves.push_back(move);
    OpponentProfile game;
    if (recordOpponentGame(game, Start, side == "w" ? WHITE : BLACK, moves) < 0 ||
        game.moves.empty()) {
      std::cerr << "Illegal game or no opponent moves at row " << row << '\n';
      return 1;
    }
    if (split == "train") {
      if (online) {
        for (const auto& sample : game.moves) {
          Position pos;
          pos.setToFen(sample.fen);
          stream.learn(sample, legalMoves(pos).size());
        }
      }
      auto& history = eval.training.moves;
      history.insert(history.end(), game.moves.begin(), game.moves.end());
    } else {
      if (++tests == 1) eval.freeze();
      for (const auto& sample : game.moves)
        if (forecasts ? !eval.forecast(sample, tests, rows)
                      : !eval.evaluate(sample, online ? &stream : nullptr)) {
          std::cerr << "Invalid distribution or index mismatch at row " << row << '\n';
          return 1;
        }
    }
  }
  if (std::cin.bad() || !tests) { std::cerr << "Read error or empty test split\n"; return 1; }
  if (forecasts) { std::cout << rows.str(); return std::cout ? 0 : 1; }
  std::cout << std::setprecision(12) << "{\"trainGames\":" << ids.size()-tests
            << ",\"testGames\":" << tests << ",\"trainMoves\":" << eval.training.moves.size()
            << ",\"keys\":" << eval.index.size() << ",\"positions\":" << eval.adaptive.n
            << ",\"covered\":" << eval.covered << ",\"coverage\":" << double(eval.covered)/eval.adaptive.n
            << ",\"uniform\":";
  eval.uniform.print();
  std::cout << ",\"adaptive\":";
  eval.adaptive.print();
  std::cout << ",\"buildUs\":" << eval.buildUs << ",\"scanUs\":";
  eval.scan.print();
  std::cout << ",\"indexedUs\":";
  eval.indexed.print();
  if (online) stream.print();
  std::cout << "}\n";
}
