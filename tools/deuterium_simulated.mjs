// SIMULATED calibration data generator for Deuterium.
//
// Everything produced here is SYNTHETIC: rows come from a hand-written logistic policy
// over generated feature values, and calibration games come from a logistic win-probability
// model. They are for plumbing/calibration tests only and must NEVER be reported as
// genuine human games or used to claim real-world accuracy. Every row is flagged
// isSimulated:true and provenance:'simulated-calibration'.
import { CATEGORIES, FEATURE_INDEX, NUM_FEATURES, FEATURE_DEFS, NUM_CLASSES } from './deuterium_schema.mjs';
import { clamp, makeRng, softmax } from './deuterium_util.mjs';
import { countLabels } from './deuterium_dataset.mjs';

export const SIMULATED_POLICY_VERSION = 'sim-policy-v1';

function gaussian(rng) {
  let u = 0;
  while (u === 0) u = rng();
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function sampleIndex(probabilities, rng) {
  let r = rng();
  for (let i = 0; i < probabilities.length; i++) {
    r -= probabilities[i];
    if (r <= 0) return i;
  }
  return probabilities.length - 1;
}

const TC_CLASSES = ['bullet', 'blitz', 'rapid', 'classical'];
const TC_WEIGHTS = [0.22, 0.42, 0.26, 0.07, 0.03]; // last = unknown
const BASE_MINUTES = { bullet: [1, 3], blitz: [3, 10], rapid: [10, 25], classical: [30, 90] };
const PIECE_TYPE_CHOICES = [1, 2, 3, 4, 5, 6];
const PIECE_TYPE_WEIGHTS = [0.42, 0.15, 0.13, 0.10, 0.10, 0.10];
const PIECE_VALUE_NORM = { 1: 0.1, 2: 0.32, 3: 0.33, 4: 0.5, 5: 0.9, 6: 1.0 };

export function generateSimulatedRows({ count = 1800, seed = 20261221 } = {}) {
  count = Math.max(0, Math.floor(Number(count) || 0));
  if (count === 0) {
    return {
      rows: [],
      summary: { note: 'SIMULATED calibration rows only - not genuine human games.', seed, games: 0, rows: 0, labelCounts: countLabels([]) },
    };
  }
  const rng = makeRng((Number(seed) >>> 0) ^ 0x51ed270b);
  const gameCount = Math.max(2, Math.min(count, Math.round(count / 60)));
  const basePerGame = Math.floor(count / gameCount);
  const remainder = count % gameCount;
  const rows = [];

  for (let g = 0; g < gameCount; g++) {
    const gameId = `sim-game-${String(g + 1).padStart(4, '0')}`;
    const gameLen = basePerGame + (g < remainder ? 1 : 0);
    if (gameLen <= 0) continue;

    const rating = Math.round(clamp(850 + rng() * 1350, 800, 2200));
    const ratingMissing = rng() < 0.04 ? 1 : 0;
    const ratingDiff = Math.round((rng() * 2 - 1) * 280);
    const tcRoll = rng();
    let acc = 0;
    let tcClass = 'unknown';
    for (let k = 0; k < TC_WEIGHTS.length; k++) {
      acc += TC_WEIGHTS[k];
      if (tcRoll < acc) { tcClass = k < 4 ? TC_CLASSES[k] : 'unknown'; break; }
    }
    let baseMinutes = 0;
    if (tcClass !== 'unknown') {
      const [lo, hi] = BASE_MINUTES[tcClass];
      baseMinutes = lo + rng() * (hi - lo);
    }
    const initialMinutesNorm = tcClass === 'unknown' ? 0 : clamp(baseMinutes / 10, 0, 1.5);

    const endgameStart = Math.floor(gameLen * (0.52 + rng() * 0.26));
    const openingMistakeGame = rng() * 1.1; // shared per-game random effect
    const tacticalGame = (rng() - 0.5) * 1.2;
    const positionalGame = (rng() - 0.5) * 1.0;
    const hasClockGame = rng() < 0.92 ? 1 : 0;
    const gameTimePressure = rng() < 0.45;

    let evalWhite = Math.round((rng() * 2 - 1) * 120);
    let materialWhite = 0; // centipawns from White's point of view
    let castled = [false, false];
    const skill = clamp((rating - 900) / 1300, 0, 1);
    const bad = 1 - skill;

    for (let ply = 1; ply <= gameLen; ply++) {
      const mover = (ply - 1) % 2 === 0 ? 0 : 1; // 0 = White
      const sign = mover === 0 ? 1 : -1;
      const phase = ply <= 20 ? 'opening' : ply >= endgameStart ? 'endgame' : 'middlegame';
      const isOpen = phase === 'opening' ? 1 : 0;
      const isMid = phase === 'middlegame' ? 1 : 0;
      const isEnd = phase === 'endgame' ? 1 : 0;

      const evalForMover = clamp((sign * evalWhite) / 500, -2, 2);
      const materialForMover = clamp((sign * materialWhite) / 1000, -1.2, 1.2);
      const noise = 0.05 + 0.22 * bad;
      const timeLeft = hasClockGame
        ? clamp(1 - (ply / gameLen) * (gameTimePressure ? 0.95 : 0.65) + gaussian(rng) * 0.02, 0, 1.2)
        : 0.5;
      const timeSpent = hasClockGame ? clamp(rng() * 0.035 + (rng() < 0.08 ? 0.06 : 0), 0, 1) : 0;
      const isTimePressure = hasClockGame && timeLeft < 0.15 ? 1 : 0;

      const hangingBefore = clamp(Math.max(0, gaussian(rng) * 0.28 + 0.35 * bad + 0.25 * (rng() < 0.18 ? 1 : 0)), 0, 1.5);
      const captureGainBefore = clamp(Math.max(0, gaussian(rng) * 0.3 + 0.2 * (isOpen ? 0 : 1)), 0, 1.5);
      const inCheckBefore = rng() < 0.035 + 0.11 * bad ? 1 : 0;

      let pieceRoll = rng();
      let pieceType = 1;
      for (let k = 0; k < PIECE_TYPE_CHOICES.length; k++) {
        if (pieceRoll < PIECE_TYPE_WEIGHTS[k]) { pieceType = PIECE_TYPE_CHOICES[k]; break; }
        pieceRoll -= PIECE_TYPE_WEIGHTS[k];
      }
      const movedPieceValueNorm = PIECE_VALUE_NORM[pieceType];
      const isPawnMove = pieceType === 1 ? 1 : 0;
      const isCapture = rng() < clamp(0.07 + 0.45 * captureGainBefore + 0.03 * (1 - skill), 0, 0.9) ? 1 : 0;
      const captureValueNorm = isCapture ? clamp(captureGainBefore * (0.45 + 0.5 * rng()) + 0.1, 0.1, 1.0) : 0;
      let isCheck = rng() < clamp(0.09 + 0.14 * isCapture + 0.05 * bad, 0, 0.6) ? 1 : 0;
      if (pieceType === 1 && isPawnMove) isCheck = Math.min(isCheck, 1);
      const isCastle = isOpen && !castled[mover] && rng() < 0.16 ? 1 : 0;
      if (isCastle) castled[mover] = true;
      const isPromotion = isEnd && isPawnMove && rng() < 0.02 ? 1 : 0;

      const x = new Array(NUM_FEATURES).fill(0);
      const missing = ratingMissing && rng() < 0.9 ? 1 : 0; // mostly consistent within a game
      x[FEATURE_INDEX.ratingNorm] = missing ? 0 : clamp((rating - 1500) / 500 + gaussian(rng) * noise * 0.15, -1.2, 1.2);
      x[FEATURE_INDEX.ratingMissing] = missing;
      x[FEATURE_INDEX.ratingDiffNorm] = missing ? 0 : clamp(ratingDiff / 400 + gaussian(rng) * 0.1, -1.5, 1.5);
      x[FEATURE_INDEX.tcBullet] = tcClass === 'bullet' ? 1 : 0;
      x[FEATURE_INDEX.tcBlitz] = tcClass === 'blitz' ? 1 : 0;
      x[FEATURE_INDEX.tcRapid] = tcClass === 'rapid' ? 1 : 0;
      x[FEATURE_INDEX.tcClassical] = tcClass === 'classical' ? 1 : 0;
      x[FEATURE_INDEX.tcUnknown] = tcClass === 'unknown' ? 1 : 0;
      x[FEATURE_INDEX.initialMinutesNorm] = initialMinutesNorm;
      x[FEATURE_INDEX.plyNorm] = clamp(ply / 100, 0, 2);
      x[FEATURE_INDEX.phaseOpening] = isOpen;
      x[FEATURE_INDEX.phaseMiddlegame] = isMid;
      x[FEATURE_INDEX.phaseEndgame] = isEnd;
      x[FEATURE_INDEX.evalBeforeNorm] = clamp(evalForMover + gaussian(rng) * noise * 0.08, -2, 2);
      x[FEATURE_INDEX.materialBeforeNorm] = clamp(materialForMover + gaussian(rng) * 0.02, -1.2, 1.2);
      x[FEATURE_INDEX.timeLeftFraction] = timeLeft;
      x[FEATURE_INDEX.timeSpentFraction] = timeSpent;
      x[FEATURE_INDEX.isTimePressure] = isTimePressure;
      x[FEATURE_INDEX.hasClock] = hasClockGame;
      x[FEATURE_INDEX.inCheckBefore] = inCheckBefore;
      x[FEATURE_INDEX.threatAgainstMoverNorm] = hangingBefore;
      x[FEATURE_INDEX.captureGainBeforeNorm] = captureGainBefore;
      x[FEATURE_INDEX.isCapture] = isCapture;
      x[FEATURE_INDEX.captureValueNorm] = captureValueNorm;
      x[FEATURE_INDEX.isCheck] = isCheck;
      x[FEATURE_INDEX.isCastle] = isCastle;
      x[FEATURE_INDEX.isPromotion] = isPromotion;
      x[FEATURE_INDEX.movedPieceValueNorm] = movedPieceValueNorm;
      x[FEATURE_INDEX.isPawnMove] = isPawnMove;

      // Simulated "truth": a synthetic logistic policy, not chess analysis.
      const bigPiece = movedPieceValueNorm >= 0.85 ? 1 : 0;
      const e = x[FEATURE_INDEX.evalBeforeNorm];
      const logits = new Array(NUM_CLASSES).fill(0);
      logits[0] = 0.9 + 1.3 * skill - 0.35 * isTimePressure - 0.9 * hangingBefore - 0.5 * inCheckBefore + 0.3 * isCastle;
      logits[1] = -1.7 + 2.0 * hangingBefore + 0.9 * bad + 0.65 * isTimePressure + 0.6 * inCheckBefore +
        0.35 * isCapture - 0.5 * isCheck - 0.3 * e + tacticalGame;
      logits[2] = -1.8 + 0.5 * (isMid + isEnd) + 0.8 * bad + 0.55 * isTimePressure + 0.25 * (1 - isCapture) +
        0.25 * Math.max(0, -e) + 0.35 * bigPiece * (isMid + isEnd) + positionalGame;
      logits[3] = -2.1 + 1.45 * isOpen + 0.7 * bad + 0.85 * isOpen * bigPiece + 0.35 * isOpen * (1 - isPawnMove) +
        openingMistakeGame - 0.2 * isCapture * isOpen;
      const probabilities = softmax(logits);
      const label = sampleIndex(probabilities, rng);

      rows.push({
        id: `sim:${gameId}:${ply}`,
        gameId,
        ply,
        moveNumber: Math.ceil(ply / 2),
        mover: mover === 0 ? 'white' : 'black',
        features: x,
        label,
        labelName: CATEGORIES[label],
        labelVersion: `${SIMULATED_POLICY_VERSION}-synthetic-label`,
        provenance: 'simulated-calibration',
        isSimulated: true,
        groupId: `sim:${gameId}`,
        meta: { simulated: true, simulatedRating: rating, simulatedTcClass: tcClass, simulatedPhase: phase },
        evidence: { simulatedPolicy: SIMULATED_POLICY_VERSION, sampledFrom: 'synthetic-logistic-policy' },
        source: { generator: 'tools/deuterium_simulated.mjs', simulated: true, seed },
      });

      // Advance the synthetic walk (material + noisy eval from White's view).
      if (isCapture) materialWhite += sign * Math.round(captureValueNorm * 1000 * (0.5 + 0.5 * rng()));
      const swing = materialWhite * 0.72 + gaussian(rng) * (35 + 25 * bad);
      evalWhite = Math.round(clamp(evalWhite * 0.55 + swing, -1000, 1000));
    }
  }

  return {
    rows,
    summary: {
      note: 'SIMULATED calibration rows only - not genuine human games.',
      generator: 'tools/deuterium_simulated.mjs',
      policyVersion: SIMULATED_POLICY_VERSION,
      seed,
      games: new Set(rows.map((r) => r.gameId)).size,
      rows: rows.length,
      labelCounts: countLabels(rows),
    },
  };
}

// SIMULATED calibration games (player vs Tritium at different difficulty settings) for
// exercising the skill estimator. Not real match data.
export function generateSimulatedCalibrationGames({ seed = 20261221 } = {}) {
  const rng = makeRng((Number(seed) >>> 0) ^ 0x2f6e2b1);
  const players = [
    { playerId: 'sim-newcomer', trueRating: 950, games: 14 },
    { playerId: 'sim-club-player', trueRating: 1400, games: 16 },
    { playerId: 'sim-strong-player', trueRating: 1850, games: 16 },
  ];
  const games = [];
  for (const spec of players) {
    for (let i = 0; i < spec.games; i++) {
      // Deliberately uneven opponent difficulty, including a couple of extreme mismatches.
      const offsets = [-300, -150, -50, 0, 80, 180, 300];
      const offset = offsets[Math.floor(rng() * offsets.length)];
      const opponentRating = Math.round(clamp(spec.trueRating + offset + (rng() - 0.5) * 80, 600, 2800));
      const opponentRd = 70;
      const expected = 1 / (1 + 10 ** ((opponentRating - spec.trueRating) / 400));
      const r = rng();
      const drawProb = 0.10;
      const score = r < expected * (1 - drawProb) ? 1 : r < expected * (1 - drawProb) + drawProb ? 0.5 : 0;
      games.push({
        gameId: `sim-cal-${spec.playerId}-${String(i + 1).padStart(2, '0')}`,
        playerId: spec.playerId,
        opponent: 'Tritium',
        opponentRating,
        opponentRd,
        score,
        simulated: true,
        trueRatingForEvaluationOnly: spec.trueRating,
        source: 'tools/deuterium_simulated.mjs::generateSimulatedCalibrationGames',
        seed,
      });
    }
  }
  return games;
}

// Keep the schema import check honest in tests: every defined feature must be written.
export const SIMULATED_FEATURE_COUNT = FEATURE_DEFS.length;
