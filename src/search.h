#pragma once

#include "history.h"
#include "nnue.h"
#include "position.h"
#include "types.h"

#include <atomic>
#include <condition_variable>
#include <vector>

namespace Search {

  struct Settings {

    int64_t time[COLOR_NB], inc[COLOR_NB], movetime, startTime;
    int movestogo, depth;
    uint64_t nodes;
    // Optional single-controller result. Read only after waitForSearch().
    Move* selectedMove = nullptr;
    bool fullDepthRetries = false; // Offline comparison only
    bool ponder = false; // UCI pondering: no time limit until ponderhit

    Position position;

    std::vector<uint64_t> prevPositions;

    Settings();

    inline bool standardTimeLimit() const {
      return time[WHITE] || time[BLACK];
    }
  };

  struct SearchInfo {
    Score staticEval;
    Move playedMove;
    bool playedCap;

    Move killerMove;

    Move pv[MAX_PLY];
    int pvLength;

    // [piece to]
    int16_t* contHistory;
  };

  // A sort of header of the search stack, so that plies behind 0 are accessible and
  // it's easier to determine conthist score, improving, ...
  constexpr int SsOffset = 6;

  class Thread {

  public:

    std::mutex mutex;
    std::condition_variable cv;

    std::atomic<bool> searching{false};
    std::atomic<bool> exitThread{false};

    std::atomic<int> completeDepth{0};
    std::atomic<uint64_t> nodesSearched{0};
    std::atomic<uint64_t> tbHits{0};

    // Published by the controller before waking the worker.
    bool useModularEval = false;

    Thread();

    void resetHistories();

    void idleLoop();

    // Offline, single-controller diagnostics after waitForSearch only.
    // Return only the MultiPV lines of a completed fixed-depth search.
    std::vector<Move_Score> completedLines(int depth);

  private:

    int64_t optimumTime = 0, maxTime = 0;
    uint32_t maxTimeCounter = 0;

    int rootDepth = 0;

    int ply = 0;

    int keyStackHead = 0;
    Key keyStack[100 + MAX_PLY];

    int accumStackHead = 0;
    NNUE::Accumulator accumStack[MAX_PLY];

    SearchInfo searchStack[MAX_PLY + SsOffset];

    RootMoveList rootMoves;
    int finishedLines = 0;
    int pvIdx = 0;

    MainHistory mainHistory;
    PawnHistory pawnHistory;
    CaptureHistory captureHistory;
    ContinuationHistory contHistory;
    CounterMoveHistory counterMoveHistory;
    PawnCorrHist pawnCorrhist;
    NonPawnCorrHist wNonPawnCorrhist;
    NonPawnCorrHist bNonPawnCorrhist;

    NNUE::FinnyTable finny;

    Score searchPrevScore;

    void refreshAccumulator(Position& pos, NNUE::Accumulator& acc, Color side);

    void updateAccumulator(Position& pos, NNUE::Accumulator& acc);

    Score doEvaluation(Position& position);

    void sortRootMoves(int offset);

    bool visitRootMove(Move move);

    void playNullMove(Position& pos, SearchInfo* ss);

    void cancelNullMove();

    void playMove(Position& pos, Move move, SearchInfo* ss);

    void cancelMove();

    int getQuietHistory(Position& pos, Move move, SearchInfo* ss);

    int getCapHistory(Position& pos, Move move);

    // Perform adjustments such as 50MR, correction history, contempt, ...
    int adjustEval(Position &pos, Score staticEval);

    void updateHistories(Position& pos, int bonus, int malus, Move bestMove,
      Move* quietMoves, int quietCount, int depth, SearchInfo* ss);

    bool hasUpcomingRepetition(Position& pos, int ply);

    // Should not be called from Root node
    bool isRepetition(Position& pos, int ply);

    template<bool IsPV>
    Score qsearch(Position& position, Score alpha, Score beta, int depth, SearchInfo* ss);

    template<bool IsPV>
    Score negamax(Position& position, Score alpha, Score beta, int depth,
      bool cutNode, SearchInfo* ss, const Move excludedMove = MOVE_NONE);

    void startSearch();
  };

  template<bool root>
  int64_t perft(Position& pos, int depth);

  void initLmrTable();

  void init();

  void printInfo(int depth, int pvIdx, Score score, const std::string& pvString);
}
