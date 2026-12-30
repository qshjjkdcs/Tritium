#include "uci.h"
#include "xenon.h"
#include "bench.h"
#include "evaluate.h"
#include "evaluator.h"
#include "move.h"
#include "movegen.h"
#include "nnue.h"
#include "search.h"
#include "threads.h"
#include "tt.h"
#include "tuning.h"
#include "humanlike.h"

#include <cassert>
#include <charconv>
#include <cmath>
#include <iostream>
#include <limits>
#include <sstream>
#include <string>
#include <vector>

namespace {

  const char* StartFEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

  std::vector<uint64_t> prevPositions;

  void position(Position& pos, std::istringstream& is) {
    Move m;
    std::string token, fen;

    is >> token;

    if (token == "startpos")
    {
      fen = StartFEN;
      is >> token; // Consume the "moves" token, if any
    }
    else if (token == "fen")
      while (is >> token && token != "moves")
        fen += token + " ";
    else
      return;

    if (!tryLoadFen(pos, fen)) {
      std::cout << "info string invalid fen" << std::endl;
      return;
    }

    prevPositions.clear();
    prevPositions.push_back(pos.key);

    // Parse the move list, if any
    while (is >> token && (m = UCI::stringToMove(pos, token)) != MOVE_NONE)
    {
      DirtyPieces dirtyPieces;
      pos.doMove(m, dirtyPieces);

      // If this move reset the half move clock, we can ignore and forget all the previous position
      if (pos.halfMoveClock == 0)
        prevPositions.clear();

      prevPositions.push_back(pos.key);
    }

    // Remove the last position because it is equal to the current position
    prevPositions.pop_back();
  }

  void newGame() {
  Xenon::newGame();

    TT::clear();

    for (Search::Thread* st : Threads::searchThreads)
      st->resetHistories();
  }

  void qc(Position& pos) {
    MoveList checks;
    getQuietChecks(pos, &checks);

    for (int i = 0; i < checks.size(); i++) {
      std::cout << UCI::moveToString(checks[i].move) << std::endl;
    }
  }

  void bench() {
    constexpr int posCount = sizeof(BENCH_POSITIONS) / sizeof(char*);

    uint64_t totalNodes = 0;
    int64_t elapsed = 0;

    std::string oldMinimal = UCI::Options["Minimal"];
    UCI::Options["Minimal"].set("true");

    newGame();

    for (int i = 0; i < posCount; i++)
    {
      Search::Settings searchSettings;
      searchSettings.depth = 13;

      std::istringstream posStr(BENCH_POSITIONS[i]);
      position(searchSettings.position, posStr);

      // Start search
      searchSettings.startTime = timeMillis();
      TT::nextSearch();
      Threads::startSearch(searchSettings);

      // And wait for it to finish..
      Threads::waitForSearch();

      elapsed += timeMillis() - searchSettings.startTime;
      totalNodes += Threads::totalNodes();
    }

    std::cout << totalNodes << " nodes " << (elapsed > 0 ? totalNodes * 1000 / elapsed : 0) << " nps" << std::endl;

    UCI::Options["Minimal"].set(oldMinimal);
  }

  void benccch(std::istringstream& is) {

    // Validate the entire command before touching either resource.
    int movetime, hash, threads;
    std::string timeText, hashText, threadText, extra;
    if (!(is >> timeText >> hashText >> threadText) || (is >> extra)
        || !UCI::parseInteger(timeText, movetime) || movetime <= 0
        || !UCI::parseInteger(hashText, hash) || !UCI::Options.at("Hash").acceptsSpin(hash)
        || !UCI::parseInteger(threadText, threads) || !UCI::Options.at("Threads").acceptsSpin(threads)) {
      std::cout << "info string invalid benccch arguments" << std::endl;
      return;
    }

    Threads::setThreadCount(threads);
    TT::resize(hash);

    constexpr int posCount = sizeof(BENCH_POSITIONS) / sizeof(char*);

    uint64_t totalNodes = 0;
    int64_t elapsed = 0;

    std::string oldMinimal = UCI::Options["Minimal"];
    UCI::Options["Minimal"].set("true");

    newGame();

    for (int i = 0; i < posCount; i++)
    {
      Search::Settings searchSettings;
      searchSettings.movetime = movetime;

      std::istringstream posStr(BENCH_POSITIONS[i]);
      position(searchSettings.position, posStr);

      // Start search
      searchSettings.startTime = timeMillis();
      TT::nextSearch();
      Threads::startSearch(searchSettings);

      // And wait for it to finish..
      Threads::waitForSearch();

      elapsed += timeMillis() - searchSettings.startTime;
      totalNodes += Threads::totalNodes();
    }

    std::cout << totalNodes << " nodes " << (elapsed > 0 ? totalNodes * 1000 / elapsed : 0) << " nps" << std::endl;

    UCI::Options["Minimal"].set(oldMinimal);
  }

  // Only the command reader can release a pending ponder. Waiting first
  // would prevent it from reading stop, ponderhit or quit.
  void finishSearch() {
    Threads::stopSearch();
    Threads::ponderhit();
    Threads::waitForSearch();
  }

  void setoption(std::istringstream& is) {
    std::string token, name, value;

    is >> token;

    while (is >> token && token != "value")
      name += (name.empty() ? "" : " ") + token;

    while (is >> token)
      value += (value.empty() ? "" : " ") + token;

    if constexpr (doTuning) {
      EngineParam* param = findParam(name);
      if (param) {
        int parsed;
        if (!UCI::parseInteger(value, parsed) || parsed < param->min || parsed > param->max)
          return;
        param->value = parsed;
        Search::initLmrTable();
        return;
      }
    }

    if (UCI::Options.count(name))
      UCI::Options[name].set(value);
    else
      std::cout << "No such option: " << name << std::endl;
  }

  void go(Position& pos, std::istringstream& is, Move* result = nullptr) {

    std::string token;

    int perftPlies = -1;
    Search::Settings searchSettings;
    searchSettings.startTime = timeMillis();
    searchSettings.position = pos;
    searchSettings.selectedMove = result;
    searchSettings.prevPositions = prevPositions;

    // TimeMan adds up to 49 increments to the remaining clock.
    constexpr int64_t clockLimit = std::numeric_limits<int64_t>::max() / 50;
    bool ownClock = false, fixedTime = false;
    auto readLimit = [&](auto& target, uint64_t low, uint64_t high) {
      std::string value;
      if (!(is >> value)) return false;
      uint64_t n = 0;
      const auto end = value.data() + value.size();
      const auto parsed = std::from_chars(value.data(), end, n);
      if (parsed.ec != std::errc{} || parsed.ptr != end || n < low || n > high)
        return false;
      target = n;
      return true;
    };

    while (is >> token) {
      bool valid = true;
      if (token == "wtime" || token == "btime") {
        const Color side = token == "wtime" ? WHITE : BLACK;
        ownClock |= side == pos.sideToMove;
        valid = readLimit(searchSettings.time[side], 0, clockLimit);
      }
      else if (token == "winc" || token == "binc")
        valid = readLimit(searchSettings.inc[token == "winc" ? WHITE : BLACK], 0, clockLimit);
      else if (token == "movestogo")
        valid = readLimit(searchSettings.movestogo, 0, std::numeric_limits<int>::max());
      else if (token == "nodes")
        valid = readLimit(searchSettings.nodes, 1, std::numeric_limits<uint64_t>::max());
      else if (token == "movetime") {
        fixedTime = true;
        valid = readLimit(searchSettings.movetime, 0, clockLimit);
      }
      else if (token == "ponder")
        searchSettings.ponder = true;
      else if (token == "perft" || token == "depth") {
        const bool perft = token == "perft";
        if (!readLimit(perft ? perftPlies : searchSettings.depth, perft ? 0 : 1, MAX_PLY - 4)) {
          std::cout << "info string invalid depth" << std::endl;
          return;
        }
      }
      if (!valid) {
        std::cout << "info string invalid search limit" << std::endl;
        return;
      }
    }

    // Explicit zero is an exhausted budget. Omitted timers still allow analysis.
    if ((ownClock && !searchSettings.time[pos.sideToMove]) || (fixedTime && !searchSettings.movetime))
      searchSettings.depth = 1;

    // M9 optional human-like mode: cap the calculation horizon and say so.
    if (std::string(UCI::Options["HumanLike"]) == "true") {
      const Tritium::HumanSkill skill =
          Tritium::parseHumanSkill(std::string(UCI::Options["HumanSkill"]));
      const Tritium::HumanStyle style =
          Tritium::parseHumanStyle(std::string(UCI::Options["HumanStyle"]));
      const Tritium::HumanLikeParams hp = Tritium::humanLikeParams(skill);
      if (searchSettings.depth == 0 || searchSettings.depth > hp.maxDepth)
        searchSettings.depth = hp.maxDepth;
      std::cout << "info string HumanLike mode active: skill=" << Tritium::humanSkillName(skill)
                << " style=" << Tritium::humanStyleName(style)
                << " (offline/training use; no anti-detection)" << std::endl;
    }

    // Elo adjuster (UCI option "Elo", 800..2800; 2800 = full strength): cap the
    // search horizon to a human-like strength tier for lower target ratings.
    {
      const int elo = static_cast<int>(UCI::Options["Elo"]);
      if (elo < 2800) {
        Tritium::HumanSkill skill = Tritium::HumanSkill::Master;
        if (elo < 1000) skill = Tritium::HumanSkill::Beginner;
        else if (elo < 1300) skill = Tritium::HumanSkill::Casual;
        else if (elo < 1600) skill = Tritium::HumanSkill::Intermediate;
        else if (elo < 1900) skill = Tritium::HumanSkill::AdvancedClub;
        else if (elo < 2200) skill = Tritium::HumanSkill::Expert;
        const Tritium::HumanLikeParams hp = Tritium::humanLikeParams(skill);
        if (searchSettings.depth == 0 || searchSettings.depth > hp.maxDepth)
          searchSettings.depth = hp.maxDepth;
        std::cout << "info string Elo adjuster: elo=" << elo
                  << " skill=" << Tritium::humanSkillName(skill)
                  << " maxDepth=" << hp.maxDepth << std::endl;
      }
    }

    finishSearch();

    if (perftPlies >= 0) {
      int64_t begin = timeMillis();
      int64_t nodes = Search::perft<true>(pos, perftPlies);
      int64_t took = timeMillis() - begin;

      std::cout << "nodes: " << nodes << std::endl;
      std::cout << "time: " << took << std::endl;
      std::cout << "nps: " << (took > 0 ? nodes * 1000 / took : 0) << std::endl;
      return;
    }
    else {
      TT::nextSearch();
      Threads::startSearch(searchSettings);
    }
  }

}

void UCI::resetDesktopGame() {
  Threads::waitForSearch();
  newGame();
}

// Avoid a by-value copy of 32-byte aligned Position on the Win64 stack.
void UCI::startDesktopSearch(Position& pos, const std::vector<Key>& history, int elo, Move& result) {
  prevPositions.assign(history.begin(), history.end());
  Options["Elo"].set(std::to_string(elo));
  std::istringstream limit("movetime 750");
  result = MOVE_NONE;
  go(pos, limit, &result);
}

void UCI::loop(int argc, char* argv[]) {

  std::string token, cmd;


  Position pos;
  pos.setToFen(StartFEN);

  for (int i = 1; i < argc; ++i)
    cmd += std::string(argv[i]) + " ";

  do {
    if (argc == 1 && !std::getline(std::cin, cmd))
      cmd = "quit";

    std::istringstream is(cmd);

    token.clear();
    is >> std::skipws >> token;

    // Options can resize the thread pool or hash table. New games and
    // benchmarks also mutate state shared with running search workers.
    if (token == "setoption" || token == "ucinewgame" ||
        token == "bench" || token == "benccch")
      finishSearch();

    if (token == "quit" || token == "stop")
      finishSearch();
    else if (token == "ponderhit")
      Threads::ponderhit();

    else if (token == "uci") {
      std::cout << "id name Tritium " << engineVersion
        << "\nid author Tritium project (based on Obsidian by Gabriele Lombardo)"
        << Options
        << "\n" << paramsToUci()
        << "uciok" << std::endl;
    }
    else if (token == "qc")         qc(pos);
    else if (token == "bench")      bench();
    else if (token == "benccch")      benccch(is);
    else if (token == "setoption")  setoption(is);
    else if (token == "go")         go(pos, is);
    else if (token == "position")   position(pos, is);
    else if (token == "ucinewgame") newGame();
    else if (token == "isready")    std::cout << "readyok" << std::endl;
    else if (token == "d")          std::cout << pos << std::endl;
    else if (token == "tune")       std::cout << paramsToSpsaInput();
    else if (token == "eval") {
      NNUE::Accumulator tempAcc;
      tempAcc.refresh(pos, WHITE);
      tempAcc.refresh(pos, BLACK);
      Score eval = NNUE::evaluate(pos, tempAcc);
      if (pos.sideToMove == BLACK)
        eval = -eval;
      const int whiteCp = UCI::normalizeToCp(eval);
      std::cout << "Evaluation: " << whiteCp
                << "  (not normalized: " << eval << ")" << std::endl;
      const Tritium::WdlEstimate wdl = Tritium::wdlFromScore(whiteCp);
      std::cout << "WDL (White): win " << wdl.win << " draw " << wdl.draw
                << " loss " << wdl.loss << " (heuristic estimate)" << std::endl;
    }
    else if (!token.empty() && token[0] != '#')
      std::cout << "Unknown command: '" << cmd << "'." << std::endl;

  } while (token != "quit" && argc == 1);
}

int UCI::normalizeToCp(Score v) {

  return 100 * v / 240;
}

std::string UCI::scoreToString(Score v) {

  assert(-SCORE_INFINITE < v && v < SCORE_INFINITE);

  std::stringstream ss;

  if (abs(v) < SCORE_MATE_IN_MAX_PLY)
    ss << "cp " << UCI::normalizeToCp(v);
  else {
    if (v > 0)
      ss << "mate " << (SCORE_MATE - v + 1) / 2;
    else
      ss << "mate " << (-SCORE_MATE - v) / 2;
  }

  return ss.str();
}

std::string UCI::squareToString(Square s) {
  return std::string{ char('a' + fileOf(s)), char('1' + rankOf(s)) };
}

std::string UCI::moveToString(Move m) {

  if (m == MOVE_NONE)
    return "(none)";

  std::string move = UCI::squareToString(move_from(m)) + UCI::squareToString(move_to(m));

  if (move_type(m) == MT_PROMOTION)
    move += "  nbrq"[promo_type(m)];

  return move;
}

Move UCI::stringToMove(const Position& pos, std::string& str) {

  if (str.length() == 5)
    str[4] = char(tolower(static_cast<unsigned char>(str[4])));

  MoveList moves;
  getStageMoves(pos, ADD_ALL_MOVES, &moves);

  for (const auto& m : moves)
    if (str == UCI::moveToString(m.move) && pos.isLegal(m.move))
      return m.move;

  return MOVE_NONE;
}
