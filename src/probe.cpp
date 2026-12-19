#include "probe.h"

#include "move.h"
#include "position.h"

#include <sstream>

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
  if (candidates.empty())
    return choice;

  Score best = candidates.front().score;
  for (const auto& c : candidates)
    if (c.score > best)
      best = c.score;

  double bestProbe = -1.0;
  Score bestScore = -1000000000;
  for (const auto& c : candidates) {
    if (c.score < best - margin_)
      continue; // not objectively sound

    Position p = root;
    DirtyPieces dp;
    p.doMove(c.move, dp);
    const std::string key = positionKey(p.toFenString());

    int matches = 0;
    for (const auto& w : profile.weaknesses)
      if (positionKey(w.fen) == key)
        matches++;

    const double value = double(matches);
    if (value > bestProbe || (value == bestProbe && c.score > bestScore)) {
      bestProbe = value;
      bestScore = c.score;
      choice.move = c.move;
      choice.probeValue = value;
      choice.isProbe = value > 0.0;
    }
  }

  if (choice.move == MOVE_NONE) {
    // No candidate within the safety margin: fall back to the best score.
    Score bestS = candidates.front().score;
    Move bestM = candidates.front().move;
    for (const auto& c : candidates)
      if (c.score > bestS) {
        bestS = c.score;
        bestM = c.move;
      }
    choice.move = bestM;
  }
  return choice;
}

} // namespace Tritium
