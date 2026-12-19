// Offline only. One confirmed opponent per invocation. No profile I/O.
#include "cuckoo.h"
#include "threads.h"
#include "tt.h"
#include "interaction_study.h"
#include "shadow_rank.h"
#include <iostream>
#include <sstream>
#include <string_view>

using namespace Tritium;
constexpr auto start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

bool selftest() {
  InteractionStudy study;
  InteractionStudy::Seen seen{};
  Position pos;
  pos.setToFen("4k3/3r4/8/8/3P4/8/8/3RK3 b - - 0 1");
  auto parse = [&](std::string text) { return UCI::stringToMove(pos, text); };
  const auto capture = parse("d7d4");
  study.observe(pos, MOVE_NONE, seen);
  study.observe(pos, capture, seen);
  study.observe(pos, capture, seen);
  seen = {};
  study.observe(pos, parse("d7d8"), seen);
  if (study.cells[0].games != 2 || study.cells[0].flagged != 1 || study.contrast().supported)
    return false;
  // A pawn on d4 checks a king on e5. A queen on h1 toggles the other factor.
  const char* contexts[] = {
    "4k3/3r4/8/8/3P4/8/8/3RK2Q b - - 0 1",
    "8/3r4/8/4k3/3P4/2P5/8/3RK3 b - - 0 1",
    "8/3r4/8/4k3/3P4/2P5/8/3RK2Q b - - 0 1"
  };
  for (int i = 1; i < 4; ++i) {
    pos.setToFen(contexts[i-1]);
    study.observe(pos, capture, seen);
    if (study.cells[i].games != 1 || study.cells[i].flagged != 1) return false;
  }
  study.cells.fill({200, 0});
  if (study.contrast().upper <= 0 || study.contrast().lower >= 0) return false;
  study.cells[3].flagged = 200;
  if (!study.contrast().supported || study.contrast().lower <= 0) return false;

  using Design = InteractionStudy::Design;
  const auto positive = study.contrast(Design::TwoPeriods);
  if (positive.lower >= study.contrast().lower) return false;
  study.cells[3].flagged = 0;
  const auto neutral = study.contrast(Design::TwoPeriods);
  study.cells[1].flagged = 200;
  const auto negative = study.contrast(Design::TwoPeriods);
  const auto status = [](const InteractionStudy::Contrast& a, const InteractionStudy::Contrast& b) -> std::string {
    return InteractionStudy::replication(a, b);
  };
  if (status(positive, positive) != "positive" || status(negative, negative) != "negative"
      || status(positive, negative) != "reversed" || status(neutral, positive) != "inconclusive"
      || status(positive, InteractionStudy::Contrast{}) != "sparse") return false;

  study.cells.fill({20, 0});
  if (!study.contrast(Design::TwoPeriods).supported) return false;
  study.cells[2].games = 19;
  if (study.contrast(Design::TwoPeriods).supported) return false;

  pos.setToFen(start);
  const Move a = parse("e2e4"), b = parse("d2d4");
  OpponentProfile p;
  p.id = "test";
  std::vector<Move_Score> lines{{a,100},{b,90}};
  if (rankShadow(pos, lines, p, true).hypothetical != a) return false;
  for (int i = 0; i < 40; ++i) {
    recordStrategy(p, start, a, -1);
    recordStrategy(p, start, b, 1);
  }
  const auto result = rankShadow(pos, lines, p, true);
  return result.conventional == a && result.hypothetical == b
      && rankShadow(pos, lines, p, false).hypothetical == a
      && rankShadow(pos, {{a,100},{b,27}}, p, true).hypothetical == a
      && rankShadow(pos, {{a,100},{b,28}}, p, true).hypothetical == b
      && rankShadow(pos, {{a,SCORE_TB_WIN_IN_MAX_PLY},{b,SCORE_TB_WIN_IN_MAX_PLY-1}}, p, true).hypothetical == a
      && rankShadow(pos, {{a,100},{MOVE_NONE,90}}, p, true).hypothetical == MOVE_NONE;
}

InteractionStudy::Contrast report(const char* label, const InteractionStudy& study,
                                  InteractionStudy::Design design) {
  const auto c = study.contrast(design);
  std::cout << label;
  for (auto cell : study.cells) std::cout << " " << cell.flagged << "/" << cell.games;
  if (c.supported) std::cout << " effect=" << c.effect << " bounds=" << c.lower << "," << c.upper;
  else std::cout << " sparse";
  std::cout << '\n';
  return c;
}

bool run(bool confirmed) {
  InteractionStudy holdout;
  bool inHoldout = false;
  InteractionStudy study;
  OpponentProfile profile;
  profile.id = "session";
  std::set<std::string> ids;
  Search::Settings settings;
  auto& pos = settings.position;
  std::string line;
  bool query = false;
  while (std::getline(std::cin, line)) {
    std::istringstream row(line);
    std::string kind, id, color, result, token;
    if (!(row >> kind)) continue;
    if (query) return false;
    query = kind == "query";
    if (kind == "holdout") {
      if (ids.empty()) return false;
      inHoldout = true;
    } else if (!query && (kind != "game" || inHoldout)) return false;
    if (!query && (!(row >> id >> color >> result)
        || !ids.insert(id).second || (color != "w" && color != "b")
        || (result != "-1" && result != "0" && result != "1"))) return false;
    pos.setToFen(start);
    InteractionStudy::Seen seen{};
    std::set<std::string> recorded;
    int ply = 0;
    while (row >> token) {
      const Move m = UCI::stringToMove(pos, token);
      if (!m || moveToUci(m) != token || ++ply > 1024) return false;
      if (query) settings.prevPositions.push_back(pos.key);
      else if (pos.sideToMove == (color == "w" ? WHITE : BLACK))
        (inHoldout ? holdout : study).observe(pos, m, seen);
      else if (!inHoldout && recorded.insert(positionKey(pos.toFenString())).second)
        recordStrategy(profile, pos.toFenString(), m, result == "-1" ? -1 : result == "1");
      DirtyPieces dp;
      pos.doMove(m, dp);
      if (!pos.halfMoveClock) settings.prevPositions.clear();
      if (pos.halfMoveClock >= 100) return false;
    }
    if (!query && !ply) return false;
  }
  if (!query) return false;
  MoveList moves;
  getStageMoves(pos, ADD_ALL_MOVES, &moves);
  bool legal = false;
  for (int i = 0; i < moves.size(); ++i) legal |= pos.isLegal(moves[i].move);
  if (!legal) return false;
  settings.depth = 6;
  settings.fullDepthRetries = true;
  settings.startTime = timeMillis();
  TT::nextSearch();
  Threads::startSearch(settings);
  Threads::waitForSearch();
  auto* thread = Threads::mainThread();
  const auto lines = thread->completedLines(settings.depth);
  if (!thread->completedLines(settings.depth + 1).empty()) return false;
  const auto choice = rankShadow(pos, lines, profile, confirmed);
  if (!choice.conventional) return false;
  std::cout << "shadow status=" << choice.reason << " changed="
            << (choice.conventional != choice.hypothetical) << " lines=" << lines.size() << '\n';
  using Design = InteractionStudy::Design;
  const auto design = inHoldout ? Design::TwoPeriods : Design::Single;
  const auto early = report("interaction", study, design);
  if (inHoldout) {
    const auto late = report("holdout", holdout, design);
    std::cout << "replication " << InteractionStudy::replication(early, late) << '\n';
  }
  std::cout.flush();
  return true;
}

int main(int argc, char** argv) {
  Zobrist::init();
  Bitboards::init();
  positionInit();
  Cuckoo::init();
  Search::init();
  UCI::init();
  if (argc == 2 && std::string(argv[1]) == "--selftest") return selftest() ? 0 : 1;
  if (argc > 2 || (argc == 2 && std::string(argv[1]) != "--confirmed")) return 2;
  UCI::Options["MultiPV"].set("4");
  Threads::setThreadCount(1);
  TT::resize(16);
  NNUE::loadWeights();
  const bool ok = run(argc == 2);
  Threads::setThreadCount(0);
  return ok ? 0 : 2;
}

