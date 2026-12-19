#include "opponent.h"

#include <fstream>
#include <sstream>

namespace Tritium {

namespace {
void trim(std::string& s) {
  const std::size_t b = s.find_first_not_of(" \t");
  if (b == std::string::npos) {
    s.clear();
    return;
  }
  const std::size_t e = s.find_last_not_of(" \t");
  s = s.substr(b, e - b + 1);
}
} // namespace

OpponentStore::OpponentStore(const std::string& dir) : dir_(dir) {}

std::string OpponentStore::pathFor(const std::string& id) const {
  return dir_.empty() ? (id + ".profile") : (dir_ + "/" + id + ".profile");
}

bool OpponentStore::exists(const std::string& id) const {
  std::ifstream f(pathFor(id));
  return f.good();
}

bool OpponentStore::save(const OpponentProfile& p) {
  std::ofstream f(pathFor(p.id));
  if (!f)
    return false;
  f << "# Tritium opponent profile v1\n";
  f << "id " << p.id << "\n";
  f << "name " << p.name << "\n";
  f << "games " << p.games << "\n";
  f << "wins " << p.wins << "\n";
  f << "draws " << p.draws << "\n";
  f << "losses " << p.losses << "\n";
  for (const auto& m : p.moves)
    f << "move " << m.uci << " " << m.fen << "\n";
  return static_cast<bool>(f);
}

bool OpponentStore::load(const std::string& id, OpponentProfile& out) {
  std::ifstream f(pathFor(id));
  if (!f)
    return false;

  out = OpponentProfile{};
  out.id = id;

  std::string line;
  while (std::getline(f, line)) {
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
    }
  }
  return true;
}

} // namespace Tritium

