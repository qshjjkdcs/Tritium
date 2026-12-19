// Curriculum learning weights (Training Acceleration Prompt §2.4).
//
// Records carry a FEN; their game phase is derived (same material formula as
// weakness_analysis). A focus distribution (e.g. { endgame: 2 }) reweights
// phases, while a uniform floor keeps representative general-play data in the
// mixture so the curriculum cannot collapse onto one phase.

export function gamePhase(fen) {
  const board = String(fen).split(' ')[0] || '';
  let pawns = 0, minor = 0, rooks = 0, queens = 0;
  for (const ch of board) {
    switch (ch) {
      case 'p': case 'P': pawns++; break;
      case 'n': case 'N': case 'b': case 'B': minor++; break;
      case 'r': case 'R': rooks++; break;
      case 'q': case 'Q': queens++; break;
      default: break;
    }
  }
  const phase = 2 * pawns + 3 * minor + 5 * rooks + 12 * queens;
  return phase >= 70 ? 'opening' : phase >= 30 ? 'middlegame' : 'endgame';
}

// focus: { opening: 1, middlegame: 1, endgame: 2.5 } (missing -> 1)
// floor: fraction of probability mass forced to be uniform over all records.
export function curriculumWeights(records, { focus = {}, floor = 0.2 } = {}) {
  const n = records.length;
  if (n === 0) return { weights: [], phases: [], phaseCounts: {} };
  const phases = records.map(r => r.phase || gamePhase(r.fen));
  const focusW = phases.map(p => Number(focus[p] ?? 1));
  if (!Number.isFinite(floor) || !focusW.every(w => Number.isFinite(w) && w >= 0))
    throw new RangeError('Expected finite nonnegative weights and finite floor');
  // Scale before summing. With no mass on any represented phase, sample uniformly.
  const peak = focusW.reduce((a, b) => Math.max(a, b), 0);
  if (peak === 0) focusW.fill(1);
  const scale = peak || 1;
  const sum = focusW.reduce((a, b) => a + b / scale, 0);
  const f = Math.max(0, Math.min(1, floor));
  const weights = focusW.map(w => (1 - f) * (w / scale / sum) + f / n);
  const phaseCounts = {};
  for (const p of phases) phaseCounts[p] = (phaseCounts[p] || 0) + 1;
  return { weights, phases, phaseCounts };
}
