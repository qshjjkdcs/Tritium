// SPDX-License-Identifier: GPL-3.0-only
// Completion-gated Game Review entry point for capture-derived games.
// The game must already have a reconstruction whose automatic-terminal result
// is verified. This module checks that gate independently from the PGN,
// reuses the existing coach/cache analysis, and records engine + pipeline
// provenance. It does not show active-game advice or bypass completion gates.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Chess } from 'chess.js';
import { ANALYSIS_REQUEST_SCHEMA, ANALYSIS_RESULT_SCHEMA, engineIdentity } from './analysis.mjs';
import { analyze, gameDigest, replay } from './coach.mjs';
import { analysisCacheMode, defaultAnalysisCacheRoot } from './analysis-cache.mjs';
import { companionCaptureRoot, withCaptureSessionLock } from './companion.mjs';
import { practice } from './practice.mjs';
import { classifyTerminalPosition, readReconstructionResult } from './reconstruction.mjs';

export const CAPTURE_REVIEW_SCHEMA = 'deuterium-capture-review-v1';
export const CAPTURE_REVIEWER_VERSION = 'deuterium-capture-reviewer-v1';
const RESULTS = new Set(['1-0', '0-1', '1/2-1/2']);
const sha256 = text => createHash('sha256').update(text).digest('hex');

async function writeAtomic(path, contents) {
  const temporary = path + '.' + randomUUID();
  try {
    await writeFile(temporary, contents, { flag: 'wx', mode: 0o600 });
    await rename(temporary, path);
  } finally {
    await unlink(temporary).catch(() => {});
  }
}

function historyDigest(history) {
  return sha256(JSON.stringify(history.map(game => ({
    id: game.id,
    evidence: Object.fromEntries(Object.entries(game.evidence ?? {}).sort(([a], [b]) => a.localeCompare(b))),
  }))));
}

function gameReviewView(prepared, side, report) {
  const board = new Chess();
  const positions = [{
    fen: board.fen(), ply: 0, san: null, color: null,
    uci: null, from: null, to: null,
  }];
  for (const move of prepared.moves) {
    const played = board.move({ from: move.from, to: move.to, promotion: move.promotion });
    positions.push({
      fen: board.fen(), ply: positions.length, san: played.san, color: played.color,
      uci: played.from + played.to + (played.promotion ?? ''),
      from: played.from, to: played.to,
    });
  }
  const marks = (report.records ?? report.lessons ?? []).map(record => ({
    ply: record.ply, kind: record.kind, detail: record.reason ?? null,
  }));
  return {
    schema: 'deuterium-game-review-view-v1',
    side,
    result: prepared.reconstruction.completion.result,
    reason: prepared.reconstruction.completion.reason,
    initialFen: positions[0].fen,
    finalFen: positions[positions.length - 1].fen,
    positions,
    marks,
  };
}

/**
 * Validate the cached reconstruction and independently prove from its PGN that
 * the claimed ending is an automatic terminal board. `readReconstructionResult`
 * re-replays the current recognized frames and requires frame/move/final-board/
 * PGN/evidence agreement, so stale or altered recognition cannot pass merely by
 * copying a reconstructed PGN. Returns all evidence needed for a capture review
 * without starting an engine.
 */
export async function prepareCaptureReview(sessionId, {
  root = companionCaptureRoot(),
} = {}) {
  const loaded = await readReconstructionResult(sessionId, { root });
  const reconstruction = loaded.reconstruction;
  if (reconstruction.status !== 'verified-complete'
      || reconstruction.reviewEligible !== true
      || reconstruction.completion.verified !== true
      || !RESULTS.has(reconstruction.completion.result)) {
    throw new Error('Review is locked: game completion is not verified. '
      + 'Only games ending in automatically proven checkmate, stalemate or insufficient material can be reviewed.');
  }
  const moves = replay(reconstruction.pgn);
  const board = new Chess();
  for (const move of moves) board.move(move.san);
  const terminal = classifyTerminalPosition(board.fen());
  if (terminal.result === null || terminal.result !== reconstruction.completion.result
      || terminal.reason !== reconstruction.completion.reason) {
    throw new Error('Review is locked: the reconstructed PGN does not independently prove its claimed terminal result.');
  }
  return { ...loaded, moves, terminal };
}

/**
 * Analyse a verified capture game through the existing Tritium coach and shared
 * analysis cache. Writes versioned review JSON and HTML under the capture
 * session. Returns the review (with local paths), the profile evidence record
 * and HTML for optional export. Profile persistence remains the caller's
 * responsibility after consent checks.
 */
export async function reviewCaptureSession(engine, sessionId, options = {}) {
  const { root = companionCaptureRoot() } = options;
  return withCaptureSessionLock(sessionId,
    () => reviewCaptureSessionUnlocked(engine, sessionId, options), { root });
}

async function reviewCaptureSessionUnlocked(engine, sessionId, {
  root = companionCaptureRoot(), side, depth = 6, profile = { games: [] }, full = false,
  cacheRoot = defaultAnalysisCacheRoot(),
} = {}) {
  if (!['w', 'b'].includes(side) || !Number.isInteger(depth) || depth < 4 || depth > 10)
    throw new Error('Expected side w/b and depth 4 to 10');
  if (typeof full !== 'boolean') throw new Error('Review full flag must be boolean');
  const prepared = await prepareCaptureReview(sessionId, { root });
  const identity = engineIdentity(engine);
  const gameId = gameDigest(prepared.moves, side);
  const history = profile.games.filter(game => game.id !== gameId);
  const personalization = history.length
    ? { mode: 'profile-history', historyGames: history.length, historySha256: historyDigest(history) }
    : { mode: 'none', historyGames: 0, historySha256: null };
  const { report, game } = await analyze(engine, prepared.moves, side, depth, profile, full,
    { cacheRoot, includeRecords: true });
  const pgnSha256 = sha256(prepared.reconstruction.pgn);
  const fingerprintInput = JSON.stringify({
    reviewer: CAPTURE_REVIEWER_VERSION,
    engine: identity,
    sessionId,
    pgnSha256,
    side,
    depth,
    full,
    personalization,
    requestSchema: ANALYSIS_REQUEST_SCHEMA,
    resultSchema: ANALYSIS_RESULT_SCHEMA,
  });
  const reviewId = sha256(fingerprintInput).slice(0, 16);
  const source = {
    sessionId,
    capture: {
      schema: prepared.manifest.schema,
      sampleCount: prepared.manifest.sampleCount,
      changedFrameCount: prepared.manifest.frameCount,
      intervalMs: prepared.manifest.intervalMs,
    },
    recognition: {
      schema: prepared.recognition.schema,
      recognizer: prepared.recognition.recognizer,
      createdAtUtc: prepared.recognition.createdAtUtc,
    },
    reconstruction: {
      schema: prepared.reconstruction.schema,
      reconstructor: prepared.reconstruction.reconstructor,
      createdAtUtc: prepared.reconstruction.createdAtUtc,
    },
    completion: prepared.reconstruction.completion,
    pgnSha256,
    pgn: prepared.reconstruction.pgn,
  };
  const review = {
    schema: CAPTURE_REVIEW_SCHEMA,
    reviewer: CAPTURE_REVIEWER_VERSION,
    reviewId,
    createdAtUtc: new Date().toISOString(),
    engine: identity,
    analysis: {
      side,
      depth,
      full,
      multipv: 'all legal root moves for each analysed mover decision',
      decisionRecords: true,
      cache: analysisCacheMode(engine, cacheRoot),
      personalization,
      requestSchema: ANALYSIS_REQUEST_SCHEMA,
      resultSchema: ANALYSIS_RESULT_SCHEMA,
      reportSchema: report.schema,
    },
    source,
    report,
  };
  const html = practice({
    ...report,
    captureReview: {
      verified: true,
      reason: prepared.reconstruction.completion.reason,
      result: prepared.reconstruction.completion.result,
    },
    captureGame: gameReviewView(prepared, side, report),
  });
  const derivedDirectory = join(prepared.directory, 'derived');
  await mkdir(derivedDirectory, { recursive: true, mode: 0o700 });
  const outputPath = join(derivedDirectory,
    'review-' + CAPTURE_REVIEWER_VERSION + '-' + reviewId + '.json');
  const htmlPath = join(derivedDirectory,
    'review-' + CAPTURE_REVIEWER_VERSION + '-' + reviewId + '.html');
  await writeAtomic(outputPath, JSON.stringify(review, null, 2) + '\n');
  await writeAtomic(htmlPath, html);
  return { review: { ...review, outputPath, htmlPath }, game, html };
}
