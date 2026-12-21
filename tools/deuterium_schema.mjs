// Deuterium v2 shared schema constants.
//
// The feature order below is part of the model package contract. Changing the
// order/names requires a new featureDefsVersion (and a new validator gate).
// The vectors describe ONE move: pre-move context plus descriptors of the move
// that was actually played. They are usable to score a chosen/candidate move
// after the fact (or to enumerate candidate moves); they are not all known
// before the mover has chosen a move. See FEATURE_DEFS[].availability.

export const MODEL_SCHEMA = 'deuterium-model-package';
export const MODEL_SCHEMA_VERSION = 2;
export const MODEL_TYPE = 'softmax-gbdt';
export const MODEL_VERSION = 'deuterium-model-2.0.0';
export const FEATURE_SCHEMA_VERSION = 'v2';
export const LABEL_VERSION = 'heuristic-v1';

export const CATEGORIES = ['none', 'tactical', 'positional', 'opening'];

const def = (name, group, availability, missingDefault, range, description) => ({
  name, group, availability, missingDefault, range, description,
});

// Range is informational (the extractor clamps to it); '—' means unbounded / one-hot.
export const FEATURE_DEFS = [
  def('ratingNorm', 'context', 'pre-move', 0, [-1.2, 1.2],
    'Mover rating: (moverElo - 1500) / 500, clamped; 0 when the mover rating is unknown.'),
  def('ratingMissing', 'context', 'pre-move', 1, [0, 1],
    '1 when the mover has no Elo header, else 0.'),
  def('ratingDiffNorm', 'context', 'pre-move', 0, [-1.5, 1.5],
    'Mover rating minus opponent rating, divided by 400, clamped; 0 if either rating is missing.'),
  def('tcBullet', 'context', 'pre-move', 0, [0, 1],
    '1 if the game is bullet (estimated duration < 179s).'),
  def('tcBlitz', 'context', 'pre-move', 0, [0, 1],
    '1 if the game is blitz (179s <= estimated duration < 479s).'),
  def('tcRapid', 'context', 'pre-move', 0, [0, 1],
    '1 if the game is rapid (479s <= estimated duration < 1499s).'),
  def('tcClassical', 'context', 'pre-move', 0, [0, 1],
    '1 if the game is classical (estimated duration >= 1499s).'),
  def('tcUnknown', 'context', 'pre-move', 1, [0, 1],
    '1 when no time control could be parsed (all tc* flags then 0 except this one).'),
  def('initialMinutesNorm', 'context', 'pre-move', 0, [0, 1.5],
    'Initial clock in minutes / 10, clamped to 1.5; 0 when time control is unknown.'),
  def('plyNorm', 'context', 'pre-move', 0, [0, 2],
    'Ply number at which the move was played (/100, 1-based, clamped).'),
  def('phaseOpening', 'context', 'pre-move', 0, [0, 1],
    '1 during the opening: ply <= 20 (first ten full moves).'),
  def('phaseMiddlegame', 'context', 'pre-move', 0, [0, 1],
    '1 when neither opening nor endgame.'),
  def('phaseEndgame', 'context', 'pre-move', 0, [0, 1],
    '1 when not opening and (total non-pawn material <= 2600cp or ply >= 100).'),
  def('evalBeforeNorm', 'context', 'pre-move', 0, [-2, 2],
    'HEURISTIC static eval proxy for the mover before the move (material + hand-written piece-square/activity/pawn-structure terms), /500, clamped to [-2,2]. Not an engine evaluation.'),
  def('materialBeforeNorm', 'context', 'pre-move', 0, [-1.2, 1.2],
    'Heuristic material balance for the mover before the move (cp) / 1000, clamped.'),
  def('timeLeftFraction', 'context', 'pre-move', 0.5, [0, 1.2],
    'Clock remaining / initial time, clamped; 0.5 when no clock is available.'),
  def('timeSpentFraction', 'context', 'pre-move', 0, [0, 1],
    'Approximate time spent on the previous own move / initial time, clamped; 0 when unavailable.'),
  def('isTimePressure', 'context', 'pre-move', 0, [0, 1],
    '1 if a clock is available and timeLeftFraction < 0.15.'),
  def('hasClock', 'context', 'pre-move', 0, [0, 1],
    '1 when a clock value and initial time were available for this move.'),
  def('inCheckBefore', 'context', 'pre-move', 0, [0, 1],
    '1 if the mover is in check before the move.'),
  def('threatAgainstMoverNorm', 'context', 'pre-move', 0, [0, 1.5],
    'HEURISTIC: material the opponent could win immediately (simple attack/defence scan, no pins/search) / 1000, clamped.'),
  def('captureGainBeforeNorm', 'context', 'pre-move', 0, [0, 1.5],
    'HEURISTIC: material the mover could win immediately with a capture (simple attack/defence scan) / 1000, clamped.'),
  def('isCapture', 'actual-move', 'actual-move', 0, [0, 1],
    '1 if the move captured a piece (including en passant).'),
  def('captureValueNorm', 'actual-move', 'actual-move', 0, [0, 1],
    'Value of the captured piece / 1000, clamped; 0 for non-captures.'),
  def('isCheck', 'actual-move', 'actual-move', 0, [0, 1],
    '1 if the move gives check.'),
  def('isCastle', 'actual-move', 'actual-move', 0, [0, 1],
    '1 if the move is castling.'),
  def('isPromotion', 'actual-move', 'actual-move', 0, [0, 1],
    '1 if the move promotes a pawn.'),
  def('movedPieceValueNorm', 'actual-move', 'actual-move', 0, [0, 1],
    'Nominal value of the moved piece (P100 N320 B330 R500 Q900 K1000) / 1000.'),
  def('isPawnMove', 'actual-move', 'actual-move', 0, [0, 1],
    '1 if the moved piece is a pawn.'),
];

export const FEATURE_NAMES = FEATURE_DEFS.map((f) => f.name);
export const NUM_FEATURES = FEATURE_DEFS.length;
export const NUM_CLASSES = CATEGORIES.length;
export const FEATURE_INDEX = Object.freeze(Object.fromEntries(FEATURE_NAMES.map((n, i) => [n, i])));

export const LABEL_DEFINITIONS = {
  none: 'No heuristic mistake rule fired.',
  tactical: 'Move leaves material hanging (opponent simple-capture gain >= 100cp) or the mover loses >= 100cp of material over the opponent reply actually played.',
  opening: 'Opening phase (ply <= 20), not tactical, and a heuristic opening-principle violation fired (early non-capture queen sortie through move 5, same non-king piece moved twice in a row through move 8, or a non-castling king move through move 8).',
  positional: 'Not tactical, not opening, and the heuristic static eval proxy (material + hand-written positional terms) dropped by >= 20cp for the mover after the move.',
};

export const LABEL_NOTES = [
  'HEURISTIC labels only: produced by deterministic material/activity/opening rules in tools/deuterium_features.mjs.',
  'No teacher engine or human annotation is used. Real games therefore have noisy labels; accuracy measures agreement with these rules, not true chess mistakes.',
  'Heuristics ignore pins, x-rays, deep tactics and long-term strategy; deliberate sacrifices can be labelled tactical.',
  'evalBeforeNorm and positional drops use a static material/activity proxy, not Stockfish or Lichess evals.',
  'Simulated rows are generated from a synthetic policy and are NOT genuine human games; simulated metrics never substitute for real ones.',
];

export const PROFILE_SCHEMA = 'deuterium-player-profile';
export const PROFILE_SCHEMA_VERSION = 1;
