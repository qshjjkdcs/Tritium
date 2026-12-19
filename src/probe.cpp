#include "probe.h"

#include "movegen.h"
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
  if (candidates.empty())
    return choice;

  MoveList generated;
  getStageMoves(root, ADD_ALL_MOVES, &generated);
  std::vector<ProbeCandidate> valid;
  Score best = -SCORE_INFINITE;
  for (const auto& c : candidates) {
    if (c.score <= -SCORE_INFINITE || c.score >= SCORE_INFINITE)
      continue;
    for (int i = 0; i < generated.size(); ++i) {
      if (generated[i].move != c.move || !root.isLegal(c.move))
        continue;
      valid.push_back(c);
      if (c.score > best) {
        best = c.score;
        choice.move = c.move;
      }
      break;
    }
  }

  // Mate and tablebase distances are not centipawns.
  if (choice.move == MOVE_NONE || best >= SCORE_TB_WIN_IN_MAX_PLY
      || best <= SCORE_TB_LOSS_IN_MAX_PLY || profile.weaknesses.empty())
    return choice;

  std::unordered_map<std::string, std::size_t> counts;
  for (const auto& w : profile.weaknesses)
    ++counts[positionKey(w.fen)];

  Score selectedScore = best;
  for (const auto& c : valid) {
    if (c.score <= SCORE_TB_LOSS_IN_MAX_PLY || best - c.score > margin_)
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
      choice = {c.move, value, true};
    }
  }
  return choice;
}

} // namespace Tritium
