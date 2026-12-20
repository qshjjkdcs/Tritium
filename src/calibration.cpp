#ifdef _WIN32
#include "calibration.h"
#include "movegen.h"
#include "threads.h"
#include "uci.h"
#include <algorithm>
#include <fstream>
#include <mutex>
#ifndef NOMINMAX
#define NOMINMAX
#endif
#define WIN32_LEAN_AND_MEAN
#include <windows.h>

namespace Deuterium {
int Level::target() const {
  int elo=1400, step=400;
  for (char r:results) {
    elo+=step*((r=='W')-(r=='L'));
    step/=2;
  }
  return elo;
}

bool Level::record(char r) {
  if (ready() || (r!='W' && r!='D' && r!='L')) return false;
  results+=r;
  return true;
}

bool Level::load(const std::filesystem::path& path) {
  results.clear();
  std::ifstream in(path,std::ios::binary);
  if (!in) return GetFileAttributesW(path.c_str())==INVALID_FILE_ATTRIBUTES &&
                     GetLastError()==ERROR_FILE_NOT_FOUND;
  char data[6]{};
  in.read(data,sizeof(data));
  std::string raw(data,size_t(in.gcount()));
  if (!in.eof() || raw.size()<4 || raw.size()>5 || raw.substr(0,3)!="D1:" ||
      raw.find_first_not_of("WDL",3)!=std::string::npos) return false;
  results=raw.substr(3);
  return true;
}

bool Level::save(const std::filesystem::path& path) const {
  if (path.empty() || results.empty() || results.size()>2 ||
      results.find_first_not_of("WDL")!=std::string::npos) return false;
  std::error_code ec;
  std::filesystem::create_directories(path.parent_path(),ec);
  if (ec) return false;
  // Serialize concurrent windows. Never overwrite unknown data or stale progress.
  auto tmp=path.wstring()+L".writing";
  HANDLE f=CreateFileW(tmp.c_str(),GENERIC_WRITE,0,nullptr,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,nullptr);
  if (f==INVALID_HANDLE_VALUE) return false;
  Level old;
  std::string data="D1:"+results;
  DWORD n=0;
  bool ok=old.load(path) && old.results==results.substr(0,results.size()-1) &&
          WriteFile(f,data.data(),DWORD(data.size()),&n,nullptr) && n==data.size() && FlushFileBuffers(f);
  CloseHandle(f);
  if (ok && MoveFileExW(tmp.c_str(),path.c_str(),MOVEFILE_REPLACE_EXISTING|MOVEFILE_WRITE_THROUGH)) return true;
  DeleteFileW(tmp.c_str());
  return false;
}

struct Game::State {
  Position pos{};
  std::vector<Key> history, repetitions;
  Key repetitionKey{};
  Move reply=MOVE_NONE;
  int oldElo=0;
};

Game::Game()=default;
Game::~Game() { stop(); }

void Game::start(bool asBlack,int elo) {
  stop();
  UCI::resetDesktopGame();
  state=std::make_unique<State>();
  state->pos.setToFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
  black=asBlack;opponent=elo;last.clear();outcome=0;reason.clear();
  refresh();
}

void Game::refresh() {
  auto& p=state->pos;
  check=bool(p.checkers);
  board.clear();
  for(int i=0;i<64;++i) board+=".PNBRQK..pnbrqk."[int(p.board[i^56])];
  legal=" ";
  MoveList moves;
  getStageMoves(p,ADD_ALL_MOVES,&moves);
  bool ep=false;
  for (auto m:moves) if (p.isLegal(m.move)) {
    legal+=UCI::moveToString(m.move)+" ";
    ep|=move_type(m.move)==MT_EN_PASSANT;
  }
  state->repetitionKey=p.key;
  if (!ep && p.epSquare!=SQ_NONE) state->repetitionKey^=ZOBRIST_EP[fileOf(p.epSquare)];
  auto minor=p.pieces(KNIGHT)|p.pieces(BISHOP);
  constexpr uint64_t light=0x55AA55AA55AA55AAULL;
  bool dead=!(p.pieces(PAWN)|p.pieces(ROOK)|p.pieces(QUEEN)) &&
            (BitCount(minor)<=1 || (!p.pieces(KNIGHT) && (!(minor&light) || !(minor&~light))));
  if (legal==" " && check) {
    reason=L"Checkmate";
    outcome=humanTurn()?'L':'W';
    return;
  }
  if (legal==" ") reason=L"Stalemate";
  else if (dead) reason=L"Insufficient material";
  else if (p.is50mrDraw()) reason=L"Fifty-move rule";
  else if (std::count(state->repetitions.begin(),state->repetitions.end(),state->repetitionKey)>=2)
    reason=L"Threefold repetition";
  if (!reason.empty()) outcome='D';
}

bool Game::humanTurn() const {
  return state && !outcome && (state->pos.sideToMove==BLACK)==black;
}

bool Game::play(std::string uci) {
  if (!state || thinking || outcome) return false;
  auto& p=state->pos;
  Move move=UCI::stringToMove(p,uci);
  if (move==MOVE_NONE) return false;
  state->history.push_back(p.key);
  state->repetitions.push_back(state->repetitionKey);
  DirtyPieces dirty{};
  p.doMove(move,dirty);
  if (!p.halfMoveClock) {state->history.clear();state->repetitions.clear();}
  last=uci;
  refresh();
  return true;
}

void Game::resign() {
  if (!state || outcome) return;
  stop();outcome='L';reason=L"Resigned";
}

void Game::requestReply() {
  if (!state || thinking || outcome || humanTurn()) return;
  state->oldElo=int(UCI::Options["Elo"]);
  UCI::startDesktopSearch(state->pos,state->history,opponent,state->reply);
  thinking=true;
}

void Game::stop() {
  if (!thinking) return;
  Threads::stopSearch();
  Threads::waitForSearch();
  UCI::Options["Elo"].set(std::to_string(state->oldElo));
  thinking=false;
}

bool Game::poll() {
  if (!thinking) return false;
  {
    auto worker=Threads::mainThread();
    std::unique_lock lock(worker->mutex,std::try_to_lock);
    if (!lock || worker->searching) return false;
  }
  stop();
  if (!play(UCI::moveToString(state->reply))) reason=L"Search interrupted";
  return true;
}
}
#endif
