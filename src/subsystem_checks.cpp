#ifdef _WIN32
#include "subsystems.h"
#include "uci.h"
#include "prediction.h"
#include "evaluator.h"
#include "search.h"
#include <cmath>

// Bounded, user-initiated diagnostics. Never called from UCI or search.
std::wstring Subsystems::runCheck(const Subsystems::Module& module) {
  const std::string id=module.id;
  using std::to_wstring;
  Position pos;
  if (id=="protium") {
    pos.setToFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
    const auto count=Search::perft<false>(pos,3);
    return L"Start position: "+to_wstring(count)+L" nodes (expected 8902)";
  }
  if (id=="helium") {
    pos.setToFen("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1");
    Tritium::OpponentProfile fixture;
    fixture.kind="engine";
    for (auto move:{"e7e5","c7c5","e7e5"}) fixture.moves.push_back({move,pos.toFenString()});
    const auto pred=Tritium::ResponsePredictor().predict(fixture,pos);
    if (!pred.best()) return L"No prediction available";
    auto& move=pred.best()->uci;
    return L"After 1. e4: "+std::wstring(move.begin(),move.end())+L" leads among "+to_wstring(pred.moves.size())+L" replies";
  }
  if (id=="boron") {
    const int count=int(UCI::Options["Threads"]);
    return to_wstring(count)+(count==1?L" thread":L" threads")+L"   /   "+to_wstring(int(UCI::Options["Hash"]))+L" MB hash";
  }
  Tritium::NnueEvaluator evaluator;
  if (id=="beryllium") {
    pos.setToFen("4k3/8/8/8/8/8/3Q4/4K3 w - - 0 1");
    const auto score=evaluator.evaluate(pos);
    return L"White score: "+to_wstring(score)+L" engine units (expected positive)";
  }
  if (id=="argon") {
    double sum=0, squares=0;
    for (auto fen:{"4k3/8/8/8/8/8/3Q4/4K3 w - - 0 1","4k3/3q4/8/8/8/8/8/4K3 b - - 0 1",
                   "4k3/8/8/8/8/8/8/4K3 w - - 0 1","rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"}) {
      pos.setToFen(fen);
      double s=evaluator.evaluate(pos);
      sum+=s; squares+=s*s;
    }
    return L"Score standard deviation: "+to_wstring(std::lround(std::sqrt(squares/4-sum*sum/16)))+L" engine units";
  }
  if (id=="xenon") return L"Normal mode ready; Boost and Maximum are experimental";
  if (id=="fusion") return L"Tritium Fusion trainer shell";
  return L"Unavailable";
}
#endif
