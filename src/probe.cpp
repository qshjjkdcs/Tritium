#include "probe.h"

#include "root_candidates.h"
#include "position.h"

#include <sstream>
#include <unordered_map>

namespace Tritium {

std::string positionKey(const std::string& fen) {
  std::istringstream is(fen);
  std::string board, side, castling, ep;
  if (!(is >> board >> side >> castling >> ep))
    return fen;
  return board + " " + side + " " + castling + " " + ep;
}

ActiveProber::ActiveProber(Score marginCp) : margin_(marginCp < 0 ? 0 : marginCp) {}

ProbeChoice ActiveProber::select(const Position& root,
                                 const std::vector<ProbeCandidate>& candidates,
                                 const OpponentProfile& profile) const {
  ProbeChoice choice;
  const RootCandidates ranked(root, candidates, &ProbeCandidate::score);
  choice.baseline = ranked.best.move;
  choice.move = choice.baseline;
  if (!ranked.canAdapt() || profile.weaknesses.empty())
    return choice;

  std::unordered_map<std::string, std::size_t> counts;
  for (const auto& w : profile.weaknesses)
    ++counts[positionKey(w.fen)];

  Score selectedScore = ranked.best.score;
  for (const auto& c : ranked.legal) {
    if (!ranked.withinMargin(c.score, margin_))
      continue;

    Position p = root;
    DirtyPieces dp;
    p.doMove(c.move, dp);
    const auto it = counts.find(positionKey(p.toFenString()));
    if (it == counts.end())
      continue;
    const double value = double(it->second);
    if (value > choice.probeValue || (value == choice.probeValue && c.score > selectedScore)) {
      selectedScore = c.score;
      choice.move = c.move;
      choice.probeValue = value;
      choice.isProbe = true;
      choice.objectiveCost = ranked.best.score - c.score;
    }
  }
  return choice;
}

} // namespace Tritium
