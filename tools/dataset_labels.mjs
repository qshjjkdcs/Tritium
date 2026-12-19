// Label self-play dataset records with the game outcome (side-to-move WDL
// target: 1 win, 0.5 draw, 0 loss). Joins dataset.jsonl records with
// selfplay.meta.json (per game result) from selftrain runCycle.

export function outcomeScore(result) {
  if (result === '1-0') return 1;
  if (result === '0-1') return 0;
  if (result === '1/2-1/2') return 0.5;
  throw new Error('unknown result: ' + result);
}

export function labelRecords(records, metas) {
  const byGame = new Map(metas.map(m => [m.gameId, m]));
  return records.map(r => {
    const m = byGame.get(r.game);
    if (!m) throw new Error('no meta for game ' + r.game);
    const white = outcomeScore(m.result);
    return { ...r, target: r.side === 'w' ? white : 1 - white, wdl: m.result };
  });
}
