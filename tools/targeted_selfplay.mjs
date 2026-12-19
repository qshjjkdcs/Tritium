// Targeted self-play target selection (Training Acceleration Prompt §2.7).
//
// Given weakness records ({fen, move, seeLossCp}) cluster them by canonical
// position (board, side, castling, ep — move counters dropped) and pick the
// most frequent / most severe clusters as extra self-play starting positions.
// Ordinary self-play is kept separately (callers should mix these targets with
// the general distribution, never replace it).

export function positionKeyOf(fen) {
  return String(fen).trim().split(/\s+/).slice(0, 4).join(' ');
}

export function selectWeaknessTargets(weaknesses, { limit = 64, minLoss = 100 } = {}) {
  const byKey = new Map();
  for (const w of weaknesses) {
    if (!w || !w.fen) continue;
    const key = positionKeyOf(w.fen);
    let c = byKey.get(key);
    if (!c) byKey.set(key, c = { key, sampleFen: w.fen, count: 0, maxLoss: 0, totalLoss: 0 });
    c.count++;
    const loss = Number(w.seeLossCp) || 0;
    c.maxLoss = Math.max(c.maxLoss, loss);
    c.totalLoss += loss;
  }
  const clusters = [...byKey.values()]
    .filter(c => c.maxLoss >= minLoss)
    .map(c => ({ ...c, avgLoss: c.totalLoss / c.count }))
    .sort((a, b) => b.count - a.count || b.totalLoss - a.totalLoss || a.key.localeCompare(b.key));
  return clusters.slice(0, Math.max(0, limit));
}
