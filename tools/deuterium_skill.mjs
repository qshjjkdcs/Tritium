// Glicko-1 style skill estimator with explicit uncertainty + separate PLAYER PROFILE schema.
//
// Player profiles are per-player state (skill belief, calibration game history, difficulty
// preference). They are validated separately and must never be embedded in the global
// GBDT model package. Calibration results may be genuine Tritium-vs-human games or
// clearly flagged simulated games (provenance.simulatedGames / realGames).
import { PROFILE_SCHEMA, PROFILE_SCHEMA_VERSION } from './deuterium_schema.mjs';
import { clamp, round } from './deuterium_util.mjs';

const Q = Math.log(10) / 400;
export const GLICKO_DEFAULTS = Object.freeze({
  initialRating: 1500, initialRd: 350, minRd: 30, maxRd: 350,
});

function gOf(rd) {
  return 1 / Math.sqrt(1 + (3 * Q * Q * rd * rd) / (Math.PI * Math.PI));
}

function finite(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${name} must be a finite number`);
  return value;
}

export class GlickoSkillEstimator {
  constructor({ rating = GLICKO_DEFAULTS.initialRating, rd = GLICKO_DEFAULTS.initialRd, games = 0 } = {}) {
    finite(rating, 'rating');
    finite(rd, 'rd');
    if (rd <= 0 || rd > 1000) throw new Error('rd must be in (0, 1000]');
    if (!Number.isInteger(games) || games < 0) throw new Error('games must be a non-negative integer');
    this.rating = rating;
    this.rd = rd;
    this.games = games;
  }

  static fromProfile(profile) {
    validatePlayerProfile(profile); // throws on invalid profile
    if (profile.skill.system !== 'glicko-1') throw new Error(`unsupported skill system: ${profile.skill.system}`);
    return new GlickoSkillEstimator({
      rating: profile.skill.rating, rd: profile.skill.ratingDeviation, games: profile.skill.games,
    });
  }

  expectedScore(opponentRating, opponentRd = 80) {
    finite(opponentRating, 'opponentRating');
    finite(opponentRd, 'opponentRd');
    if (opponentRd <= 0) throw new Error('opponentRd must be positive');
    const g = gOf(opponentRd);
    return 1 / (1 + 10 ** ((-g * (this.rating - opponentRating)) / 400));
  }

  // Glicko-1 single-game update. Returns {rating, rd, games, expected, delta}.
  update({ opponentRating, opponentRd = 80, score } = {}) {
    finite(opponentRating, 'opponentRating');
    finite(opponentRd, 'opponentRd');
    finite(score, 'score');
    if (opponentRd <= 0) throw new Error('opponentRd must be positive');
    if (score < 0 || score > 1) throw new Error('score must be in [0, 1] (win 1, draw 0.5, loss 0)');
    const g = gOf(opponentRd);
    const expected = 1 / (1 + 10 ** ((-g * (this.rating - opponentRating)) / 400));
    const variance = 1 / (Q * Q * g * g * expected * (1 - expected));
    const oldRating = this.rating;
    const precisionBefore = 1 / (this.rd * this.rd);
    const precisionAfter = precisionBefore + 1 / variance;
    const newRd = Math.sqrt(1 / precisionAfter);
    this.rating = oldRating + (Q / precisionAfter) * g * (score - expected);
    this.rd = clamp(newRd, GLICKO_DEFAULTS.minRd, GLICKO_DEFAULTS.maxRd);
    this.games += 1;
    return {
      rating: this.rating, rd: this.rd, games: this.games,
      expected: round(expected, 6), delta: round(this.rating - oldRating, 4),
    };
  }

  confidenceInterval(z = 1.96) {
    finite(z, 'z');
    if (z < 0) throw new Error('z must be >= 0');
    return { low: this.rating - z * this.rd, high: this.rating + z * this.rd, z };
  }

  // Lower confidence bound used as the conservative skill estimate.
  conservativeRating(z = 1.0) {
    finite(z, 'z');
    if (z < 0) throw new Error('z must be >= 0');
    return this.rating - z * this.rd;
  }

  // Conservative difficulty target: aim for `targetSuccess` against an opponent whose
  // strength is the lower confidence bound plus the Elo-scale offset for targetSuccess.
  // targetOpponentRating is on the same Elo-like scale as the ratings fed to `update`.
  difficultyTarget({ targetSuccess = 0.7, confidenceZ = 1.0, minRating = 400, maxRating = 3000 } = {}) {
    finite(targetSuccess, 'targetSuccess');
    finite(confidenceZ, 'confidenceZ');
    if (!(targetSuccess > 0 && targetSuccess < 1)) throw new Error('targetSuccess must be in (0,1)');
    if (confidenceZ < 0) throw new Error('confidenceZ must be >= 0');
    if (!(minRating < maxRating)) throw new Error('minRating must be below maxRating');
    const conservative = this.conservativeRating(confidenceZ);
    const offset = 400 * Math.log10(targetSuccess / (1 - targetSuccess));
    const rawTarget = conservative + offset;
    const targetOpponentRating = clamp(rawTarget, minRating, maxRating);
    return {
      targetOpponentRating: round(targetOpponentRating, 2),
      rawTargetOpponentRating: round(rawTarget, 2),
      conservativeRating: round(conservative, 2),
      confidenceZ,
      targetSuccess,
      uncertaintyRd: round(this.rd, 2),
      difficulty01: round(clamp((targetOpponentRating - minRating) / (maxRating - minRating), 0, 1), 6),
      bounds: { minRating, maxRating },
      note: 'Elo-scale strength target derived from the lower confidence bound (rating - confidenceZ*rd). Mapping this to concrete Tritium level/Elo UCI settings must be calibrated externally.',
    };
  }

  toJSON() {
    return { system: 'glicko-1', rating: this.rating, ratingDeviation: this.rd, games: this.games };
  }
}

export function createPlayerProfile(playerId, {
  rating = GLICKO_DEFAULTS.initialRating, rd = GLICKO_DEFAULTS.initialRd, games = 0,
  targetSuccess = 0.7, confidenceZ = 1.0,
} = {}) {
  if (typeof playerId !== 'string' || playerId.trim() === '') throw new Error('playerId must be a non-empty string');
  const estimator = new GlickoSkillEstimator({ rating, rd, games });
  // Validate difficulty preferences eagerly.
  estimator.difficultyTarget({ targetSuccess, confidenceZ });
  return {
    schema: PROFILE_SCHEMA,
    schemaVersion: PROFILE_SCHEMA_VERSION,
    playerId,
    skill: { ...estimator.toJSON(), lastUpdatedAt: null, history: [] },
    difficulty: { targetSuccess, confidenceZ },
    provenance: {
      simulatedGames: 0, realGames: 0,
      note: 'SIMULATED game results are counted separately and are not evidence of human skill. This profile is not a model package.',
    },
    createdAt: null,
    updatedAt: null,
  };
}

export function validatePlayerProfile(profile) {
  const errors = [];
  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (!isObject(profile)) return { ok: false, errors: ['profile must be a JSON object'] };
  if (profile.schema !== PROFILE_SCHEMA) errors.push(`schema must be "${PROFILE_SCHEMA}"`);
  if (profile.schemaVersion !== PROFILE_SCHEMA_VERSION) errors.push(`unsupported profile schemaVersion (expected ${PROFILE_SCHEMA_VERSION})`);
  if (typeof profile.playerId !== 'string' || profile.playerId.trim() === '') errors.push('playerId must be a non-empty string');
  if (!isObject(profile.skill)) errors.push('skill must be an object');
  else {
    if (profile.skill.system !== 'glicko-1') errors.push('skill.system must be "glicko-1"');
    if (!(typeof profile.skill.rating === 'number' && Number.isFinite(profile.skill.rating))) errors.push('skill.rating must be finite');
    if (!(typeof profile.skill.ratingDeviation === 'number' && Number.isFinite(profile.skill.ratingDeviation) && profile.skill.ratingDeviation > 0)) errors.push('skill.ratingDeviation must be finite and > 0');
    if (!Number.isInteger(profile.skill.games) || profile.skill.games < 0) errors.push('skill.games must be a non-negative integer');
    if (!Array.isArray(profile.skill.history)) errors.push('skill.history must be an array');
    else if (profile.skill.history.length > profile.skill.games) errors.push('skill.history cannot be longer than skill.games');
    if (profile.skill.history && profile.skill.history.length > 0) {
      for (let i = 0; i < profile.skill.history.length; i++) {
        const h = profile.skill.history[i];
        if (!isObject(h)) { errors.push(`skill.history[${i}] must be an object`); break; }
        if (!(typeof h.ratingAfter === 'number' && Number.isFinite(h.ratingAfter))) { errors.push(`skill.history[${i}].ratingAfter must be finite`); break; }
        if (!(typeof h.ratingDeviationAfter === 'number' && Number.isFinite(h.ratingDeviationAfter) && h.ratingDeviationAfter > 0)) { errors.push(`skill.history[${i}].ratingDeviationAfter must be finite and > 0`); break; }
      }
    }
  }
  if (!isObject(profile.difficulty)) errors.push('difficulty must be an object');
  else {
    if (!(typeof profile.difficulty.targetSuccess === 'number' && profile.difficulty.targetSuccess > 0 && profile.difficulty.targetSuccess < 1)) errors.push('difficulty.targetSuccess must be in (0,1)');
    if (!(typeof profile.difficulty.confidenceZ === 'number' && profile.difficulty.confidenceZ >= 0)) errors.push('difficulty.confidenceZ must be >= 0');
  }
  if (!isObject(profile.provenance)) errors.push('provenance must be an object');
  else {
    if (!Number.isInteger(profile.provenance.simulatedGames) || profile.provenance.simulatedGames < 0) errors.push('provenance.simulatedGames must be a non-negative integer');
    if (!Number.isInteger(profile.provenance.realGames) || profile.provenance.realGames < 0) errors.push('provenance.realGames must be a non-negative integer');
  }
  return { ok: errors.length === 0, errors };
}

export function assertValidPlayerProfile(profile) {
  const result = validatePlayerProfile(profile);
  if (!result.ok) throw new Error(`invalid deuterium player profile: ${result.errors.slice(0, 6).join('; ')}`);
  return profile;
}

// Pure update: returns a NEW profile object, leaving the input untouched.
// maxHistory defaults to Infinity (keep all games); if capped, skill.games still counts
// every game while only the most recent history entries remain.
export function updateProfileWithGame(profile, game, { maxHistory = Infinity } = {}) {
  assertValidPlayerProfile(profile);
  if (game === null || typeof game !== 'object') throw new Error('game must be an object');
  const estimator = GlickoSkillEstimator.fromProfile(profile);
  const before = { rating: estimator.rating, rd: estimator.rd };
  const result = estimator.update({
    opponentRating: game.opponentRating,
    opponentRd: game.opponentRd === undefined ? 80 : game.opponentRd,
    score: game.score,
  });
  const simulated = game.simulated === true;
  const entry = {
    at: game.at ?? null,
    gameId: game.gameId ?? null,
    opponentId: game.opponentId ?? game.opponent ?? null,
    opponentRating: game.opponentRating,
    opponentRd: game.opponentRd === undefined ? 80 : game.opponentRd,
    score: game.score,
    simulated,
    expected: result.expected,
    ratingBefore: before.rating,
    ratingDeviationBefore: before.rd,
    ratingAfter: result.rating,
    ratingDeviationAfter: result.rd,
  };
  let history = profile.skill.history.concat(entry);
  if (Number.isFinite(maxHistory) && history.length > maxHistory) history = history.slice(-Math.max(0, Math.floor(maxHistory)));

  const next = {
    ...profile,
    skill: {
      system: 'glicko-1',
      rating: result.rating,
      ratingDeviation: result.rd,
      games: profile.skill.games + 1,
      lastUpdatedAt: game.at ?? profile.skill.lastUpdatedAt ?? null,
      history,
    },
    provenance: {
      ...profile.provenance,
      simulatedGames: profile.provenance.simulatedGames + (simulated ? 1 : 0),
      realGames: profile.provenance.realGames + (simulated ? 0 : 1),
    },
    updatedAt: game.at ?? profile.updatedAt ?? null,
  };
  return next;
}

// Feed calibration game results into per-player profiles. Results keep their input order
// within each player. Fields like trueRatingForEvaluationOnly are ignored.
export function buildProfilesFromCalibrationGames(games, { initial = {}, maxHistory = Infinity } = {}) {
  if (!Array.isArray(games)) throw new Error('games must be an array');
  const profiles = new Map();
  const order = [];
  for (let i = 0; i < games.length; i++) {
    const game = games[i];
    const playerId = game?.playerId;
    if (typeof playerId !== 'string' || playerId.trim() === '') throw new Error(`games[${i}].playerId must be a non-empty string`);
    if (!profiles.has(playerId)) {
      profiles.set(playerId, createPlayerProfile(playerId, initial));
      order.push(playerId);
    }
    profiles.set(playerId, updateProfileWithGame(profiles.get(playerId), game, { maxHistory }));
  }
  const summaries = order.map((playerId) => {
    const profile = profiles.get(playerId);
    const estimator = GlickoSkillEstimator.fromProfile(profile);
    return {
      playerId,
      games: profile.skill.games,
      realGames: profile.provenance.realGames,
      simulatedGames: profile.provenance.simulatedGames,
      rating: round(profile.skill.rating, 2),
      ratingDeviation: round(profile.skill.ratingDeviation, 2),
      conservativeRating: round(estimator.conservativeRating(profile.difficulty.confidenceZ), 2),
      difficultyTarget: estimator.difficultyTarget(profile.difficulty),
    };
  });
  return { profiles: order.map((id) => profiles.get(id)), summaries };
}
