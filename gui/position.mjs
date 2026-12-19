// Keep repetition history when the GUI game began at an arbitrary FEN.
export function positionCommand(game) {
  const moves = game.history({ verbose: true });
  const root = moves.length ? moves[0].before : game.fen();
  const replay = moves.map(move => move.lan).join(' ');
  return 'position fen ' + root + (replay ? ' moves ' + replay : '');
}
