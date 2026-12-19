#include "opponent.h"

#include "move.h"

#include <charconv>
#include <filesystem>
#include <cstdio>
#include <cerrno>
#include <fcntl.h>
#include <sys/stat.h>
#ifdef _WIN32
#include <io.h>
#include <share.h>
#else
#include <sys/file.h>
#include <unistd.h>
#endif
#include <fstream>
#include <iomanip>
#include <limits>
#include <sstream>
#include <utility>

namespace Tritium {

namespace {

// Lock a stable sidecar, not the profile inode replaced by rename. Never
// unlink it while another writer could have the previous inode open.
class ProfileWriteLock {
  int fd_;
public:
  explicit ProfileWriteLock(const std::string& path) {
#ifdef _WIN32
    fd_ = _sopen(path.c_str(), _O_RDWR | _O_CREAT | _O_NOINHERIT,
                 _SH_DENYRW, _S_IREAD | _S_IWRITE);
#else
    fd_ = ::open(path.c_str(), O_RDWR | O_CREAT | O_CLOEXEC | O_NOFOLLOW, 0600);
    if (fd_ >= 0 && ::flock(fd_, LOCK_EX | LOCK_NB) != 0) {
      ::close(fd_);
      fd_ = -1;
    }
#endif
  }
  ProfileWriteLock(const ProfileWriteLock&) = delete;
  ProfileWriteLock& operator=(const ProfileWriteLock&) = delete;
  explicit operator bool() const { return fd_ >= 0; }
  ~ProfileWriteLock() {
    if (fd_ < 0) return;
#ifdef _WIN32
    _close(fd_);
#else
    ::close(fd_);
#endif
  }
};

// Exclusive creation preserves abandoned snapshots and prevents simultaneous
// writes to the same file. Limit retries if the directory requires recovery.
bool replaceSnapshot(const std::string& path, const std::string& data) {
  for (int i = 0; i < 64; ++i) {
    const auto tmp = path + ".tmp." + std::to_string(i);
#ifdef _WIN32
    const int fd = _open(tmp.c_str(), _O_CREAT | _O_EXCL | _O_WRONLY | _O_BINARY | _O_NOINHERIT,
                         _S_IREAD | _S_IWRITE);
#else
    const int fd = ::open(tmp.c_str(), O_CREAT | O_EXCL | O_WRONLY | O_CLOEXEC, 0600);
#endif
    if (fd < 0) {
      if (errno == EEXIST) continue;
      return false;
    }
#ifdef _WIN32
    auto* file = _fdopen(fd, "wb");
    if (!file) _close(fd);
#else
    auto* file = ::fdopen(fd, "wb");
    if (!file) ::close(fd);
#endif
    bool ok = false;
    if (file) {
      const auto written = std::fwrite(data.data(), 1, data.size(), file);
      ok = std::fclose(file) == 0 && written == data.size();
    }
    if (ok) {
      std::error_code ec;
      std::filesystem::rename(tmp, path, ec);
      if (!ec) return true;
    }
    std::remove(tmp.c_str());
    return false;
  }
  return false;
}

void trim(std::string& s) {
  const std::size_t b = s.find_first_not_of(" \t");
  if (b == std::string::npos) {
    s.clear();
    return;
  }
  const std::size_t e = s.find_last_not_of(" \t");
  s = s.substr(b, e - b + 1);
}

char promoChar(PieceType pt) {
  switch (pt) {
  case KNIGHT: return 'n';
  case BISHOP: return 'b';
  case ROOK: return 'r';
  case QUEEN: return 'q';
  default: return 'q';
  }
}

PieceType promoFromChar(char c) {
  switch (c) {
  case 'n': return KNIGHT;
  case 'b': return BISHOP;
  case 'r': return ROOK;
  case 'q': return QUEEN;
  default: return QUEEN;
  }
}

} // namespace

std::string moveToUci(Move move) {
  std::string s;
  s += char('a' + fileOf(move_from(move)));
  s += char('1' + rankOf(move_from(move)));
  s += char('a' + fileOf(move_to(move)));
  s += char('1' + rankOf(move_to(move)));
  if (move_type(move) == MT_PROMOTION)
    s += promoChar(promo_type(move));
  return s;
}

Move uciToMove(const std::string& uci) {
  if ((uci.size() != 4 && uci.size() != 5)
      || uci[0] < 'a' || uci[0] > 'h' || uci[2] < 'a' || uci[2] > 'h'
      || uci[1] < '1' || uci[1] > '8' || uci[3] < '1' || uci[3] > '8'
      || (uci.size() == 5 && std::string("nbrq").find(uci[4]) == std::string::npos))
    return MOVE_NONE;
  const Square from = makeSquare(File(uci[0] - 'a'), Rank(uci[1] - '1'));
  const Square to = makeSquare(File(uci[2] - 'a'), Rank(uci[3] - '1'));
  if (uci.size() >= 5)
    return createPromoMove(from, to, promoFromChar(uci[4]));
  // Castling is encoded in UCI as king -> destination square.
  if (from == SQ_E1 && to == SQ_G1) return createMove(SQ_E1, SQ_G1, MT_CASTLING, 0);
  if (from == SQ_E1 && to == SQ_C1) return createMove(SQ_E1, SQ_C1, MT_CASTLING, 1);
  if (from == SQ_E8 && to == SQ_G8) return createMove(SQ_E8, SQ_G8, MT_CASTLING, 2);
  if (from == SQ_E8 && to == SQ_C8) return createMove(SQ_E8, SQ_C8, MT_CASTLING, 3);
  return createMove(from, to, MT_NORMAL);
}

std::string serializeProfile(const OpponentProfile& p) {
  std::ostringstream os;
  os << "# Tritium opponent profile v1\n";
  os << "id " << p.id << "\n";
  os << "name " << p.name << "\n";
  os << "kind " << p.kind << "\n";
  os << "games " << p.games << "\n";
  os << "wins " << p.wins << "\n";
  os << "draws " << p.draws << "\n";
  os << "losses " << p.losses << "\n";
  for (const auto& m : p.moves)
    os << "move " << m.uci << " " << m.fen << "\n";
  for (const auto& w : p.weaknesses) {
    const char* cat = w.category == WeaknessCategory::TacticalBlunder ? "tactical_blunder" : "tactical_blunder";
    os << "weak " << moveToUci(w.move) << " " << cat << " " << w.seeLossCp << " " << w.fen << "\n";
  }
  os << std::setprecision(std::numeric_limits<double>::max_digits10);
  for (const auto& s : p.strategies)
    os << "strat " << s.outcome << " " << s.moveUci << " " << s.positionKey << "\n";
  return os.str();
}

bool deserializeProfile(const std::string& text, OpponentProfile& out) {
  out = OpponentProfile{};
  std::istringstream all(text);
  std::string line;
  while (std::getline(all, line)) {
    if (!line.empty() && line.back() == '\r')
      line.pop_back();
    if (line.empty() || line[0] == '#')
      continue;
    std::istringstream is(line);
    std::string key;
    is >> key;
    if (key == "id") {
      is >> out.id;
    } else if (key == "name") {
      std::getline(is, out.name);
      trim(out.name);
    } else if (key == "kind") {
      is >> out.kind;
    } else if (key == "games") {
      is >> out.games;
    } else if (key == "wins") {
      is >> out.wins;
    } else if (key == "draws") {
      is >> out.draws;
    } else if (key == "losses") {
      is >> out.losses;
    } else if (key == "move") {
      RecordedMove m;
      is >> m.uci;
      std::getline(is, m.fen);
      trim(m.fen);
      out.moves.push_back(m);
    } else if (key == "weak") {
      std::string uci, cat;
      int loss = 0;
      std::string first;
      if (!(is >> uci >> cat >> first) || cat != "tactical_blunder")
        return false;
      // Original v1 records put the FEN board directly after the category.
      const bool legacy = first.find('/') != std::string::npos;
      if (!legacy) {
        const auto end = first.data() + first.size();
        const auto parsed = std::from_chars(first.data(), end, loss);
        if (parsed.ec != std::errc{} || parsed.ptr != end || loss < 0)
          return false;
      }
      Weakness w;
      w.move = uciToMove(uci);
      w.category = WeaknessCategory::TacticalBlunder;
      w.seeLossCp = loss;
      std::getline(is, w.fen);
      if (legacy) w.fen = first + w.fen;
      trim(w.fen);
      if (w.move == MOVE_NONE || w.fen.empty()) return false;
      out.weaknesses.push_back(w);
    } else if (key == "strat") {
      StrategyRecord s;
      if (!(is >> s.outcome >> s.moveUci)) return false;
      std::getline(is, s.positionKey);
      trim(s.positionKey);
      if (!validOutcome(s.outcome) || uciToMove(s.moveUci) == MOVE_NONE || s.positionKey.empty()) return false;
      out.strategies.push_back(s);
    }
  }
  return true;
}

OpponentStore::OpponentStore(const std::string& dir) : dir_(dir) {}

std::string OpponentStore::pathFor(const std::string& id) const {
  if (id.empty() || id == "." || id == ".." || id.find_first_of("/\\:") != std::string::npos)
    return {};
  for (unsigned char c : id)
    if (c <= 32 || c == 127) return {};
  return dir_.empty() ? (id + ".profile") : (dir_ + "/" + id + ".profile");
}

bool OpponentStore::exists(const std::string& id) const {
  std::ifstream f(pathFor(id));
  return f.good();
}

bool OpponentStore::save(const OpponentProfile& p) {
  const auto path = pathFor(p.id);
  if (path.empty() || (p.kind != "human" && p.kind != "engine")) return false;
  for (const auto& s : p.strategies)
    if (!validOutcome(s.outcome) || uciToMove(s.moveUci) == MOVE_NONE || s.positionKey.empty()) return false;
  ProfileWriteLock lock(path + ".lock");
  if (!lock) return false;
  std::error_code ec;
  const bool present = std::filesystem::exists(path, ec);
  if (ec) return false;
  if (present) {
    OpponentProfile previous;
    if (!load(p.id, previous) || previous.kind != p.kind) return false;
  }
  return replaceSnapshot(path, serializeProfile(p));
}

bool OpponentStore::load(const std::string& id, OpponentProfile& out) {
  std::ifstream f(pathFor(id));
  if (!f)
    return false;
  std::ostringstream ss;
  ss << f.rdbuf();
  OpponentProfile parsed;
  if (!deserializeProfile(ss.str(), parsed) || parsed.id != id
      || (parsed.kind != "human" && parsed.kind != "engine")) return false;
  out = std::move(parsed);
  return true;
}

} // namespace Tritium
