// SPDX-License-Identifier: GPL-3.0-only
// Reconstruct a legally consistent game from cached Deuterium recognition.
// Conservative rules: every saved recognition frame must be recognized; each
// distinct consecutive placement must be reachable by exactly one legal move.
// Completion is verified only by automatic board terminals (checkmate,
// stalemate or chess.js insufficient-material dead positions). Resignation,
// clock/flag, agreed draws and claimable draws are not invented.
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { Chess } from 'chess.js';
import { companionCaptureRoot, withCaptureSessionLock } from './companion.mjs';
import { readRecognitionResult } from './recognition.mjs';

export const RECONSTRUCTION_SCHEMA = 'deuterium-reconstruction-v1';
export const RECONSTRUCTOR_VERSION = 'deuterium-reconstructor-v1';
const INITIAL_PLACEMENT = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';

function placementOf(game) {
  return game.fen().split(' ')[0];
}

function moveIdentifier(move) {
  return { from: move.from, to: move.to, promotion: move.promotion };
}

function terminalCompletion(game) {
  if (game.isCheckmate()) {
    return { reason: 'checkmate', result: game.turn() === 'w' ? '0-1' : '1-0' };
  }
  if (game.isStalemate()) return { reason: 'stalemate', result: '1/2-1/2' };
  if (game.isInsufficientMaterial()) return { reason: 'insufficient-material', result: '1/2-1/2' };
  return { reason: 'no-proven-terminal', result: null };
}

/**
 * Classify automatic completion evidence for a FEN position. This does not
 * treat claimable threefold/fifty-move draws, resignations, times or agreed
 * draws as proven game endings.
 */
export function classifyTerminalPosition(fen) {
  if (typeof fen !== 'string' || !fen.trim()) throw new Error('A FEN position is required');
  return terminalCompletion(new Chess(fen));
}

function pgnDate(startedAtUtc) {
  return startedAtUtc.slice(0, 10).replaceAll('-', '.');
}

function buildPgn(game, manifest, result) {
  game.header(
    'Event', 'Deuterium reconstructed game',
    'Site', 'Local capture',
    'Date', pgnDate(manifest.startedAtUtc),
    'Round', '-',
    'White', '?',
    'Black', '?',
    'Result', result ?? '*',
  );
  const pgn = game.pgn();
  return pgn.endsWith('\n') ? pgn : pgn + '\n';
}

async function writeAtomic(path, contents) {
  const temporary = path + '.' + randomUUID();
  try {
    await writeFile(temporary, contents, { flag: 'wx', mode: 0o600 });
    await rename(temporary, path);
  } finally {
    await unlink(temporary).catch(() => {});
  }
}

/**
 * Shared read-only replay of the current recognized frames from the standard
 * initial position. Every saved frame must be recognized; duplicate
 * consecutive placements are skipped; each distinct placement must be reached
 * by exactly one legal move. Returns the replayed game, moves and terminal
 * classification used by both reconstruction and review validation.
 */
function replayRecognizedFrames(recognition) {
  const frames = recognition.frames;
  if (!Array.isArray(frames) || !frames.length)
    throw new Error('The recognition result contains no frames.');
  const uncertain = frames.filter(frame => frame.status !== 'recognized');
  if (uncertain.length) {
    const first = uncertain[0];
    throw new Error('Recognition contains ' + uncertain.length
      + ' uncertain frame(s), starting at sample ' + first.sample
      + '. Reconstruction requires every saved frame to be recognized.');
  }
  if (recognition.calibration?.board === undefined)
    throw new Error('Recognition result is missing its board calibration.');
  if (frames[0].placement !== INITIAL_PLACEMENT)
    throw new Error('First recognized placement is not the standard initial position.');

  const game = new Chess();
  const moves = [];
  let duplicates = 0;
  for (let index = 1; index < frames.length; index++) {
    const frame = frames[index];
    const target = frame.placement;
    const current = placementOf(game);
    if (target === current) { duplicates++; continue; }
    let match = null;
    let matches = 0;
    for (const candidate of game.moves({ verbose: true })) {
      const identifier = moveIdentifier(candidate);
      game.move(identifier);
      let matchesTarget = false;
      try { matchesTarget = placementOf(game) === target; }
      finally { game.undo(); }
      if (matchesTarget) {
        matches++;
        match = candidate;
        if (matches > 1) break;
      }
    }
    if (matches === 0) {
      throw new Error('No legal move connects the recognized placements at frame '
        + frame.frame + ' (sample ' + frame.sample + ').');
    }
    if (matches > 1) {
      throw new Error('More than one legal move reaches the recognized placement at frame '
        + frame.frame + ' (sample ' + frame.sample + ').');
    }
    const played = game.move(moveIdentifier(match));
    const move = {
      ply: moves.length + 1,
      color: played.color,
      san: played.san,
      uci: played.from + played.to + (played.promotion ?? ''),
      from: played.from,
      to: played.to,
      frame: frame.frame,
      sample: frame.sample,
      offsetMs: frame.offsetMs,
    };
    if (played.promotion) move.promotion = played.promotion;
    if (played.flags) move.flags = played.flags;
    moves.push(move);
  }
  const terminal = terminalCompletion(game);
  const verified = terminal.result !== null;
  const finalFrame = frames[frames.length - 1];
  if (placementOf(game) !== finalFrame.placement)
    throw new Error('The reconstructed final board does not match the last recognized placement.');
  return { frames, game, moves, duplicates, terminal, verified, finalFrame };
}

/**
 * Reconstruct one game from the cached recognition result of a completed
 * capture session. Recognition must already exist and every saved frame must
 * be recognized. The game starts from the standard initial position. Each
 * distinct successive placement must be produced by exactly one legal move.
 * The result records inferred move history, PGN and completion evidence; only
 * automatic terminal boards set reviewEligible. This does not call Tritium or
 * perform Game Review.
 */
export async function reconstructCaptureSession(sessionId, options = {}) {
  const { root = companionCaptureRoot() } = options;
  return withCaptureSessionLock(sessionId,
    () => reconstructCaptureSessionUnlocked(sessionId, options), { root });
}

async function reconstructCaptureSessionUnlocked(sessionId, {
  root = companionCaptureRoot(),
} = {}) {
  const loaded = await readRecognitionResult(sessionId, { root });
  const { recognition, manifest, directory } = loaded;
  const { frames, game, moves, duplicates, terminal, verified, finalFrame } = replayRecognizedFrames(recognition);
  const result = {
    schema: RECONSTRUCTION_SCHEMA,
    reconstructor: RECONSTRUCTOR_VERSION,
    createdAtUtc: new Date().toISOString(),
    status: verified ? 'verified-complete' : 'reconstructed-unverified',
    source: {
      sessionId,
      capture: {
        schema: manifest.schema,
        sampleCount: manifest.sampleCount,
        changedFrameCount: manifest.frameCount,
        intervalMs: manifest.intervalMs,
      },
      recognition: {
        schema: recognition.schema,
        recognizer: recognition.recognizer,
        createdAtUtc: recognition.createdAtUtc,
      },
    },
    game: {
      initialPlacement: INITIAL_PLACEMENT,
      moves,
      plyCount: moves.length,
      finalPlacement: placementOf(game),
      finalFen: game.fen(),
      sideToMove: game.turn(),
    },
    frames: {
      savedFrames: frames.length,
      recognizedFrames: frames.length,
      uncertainFrames: 0,
      duplicateStatesSkipped: duplicates,
    },
    completion: {
      verified,
      reason: terminal.reason,
      result: terminal.result,
      evidence: verified ? {
        kind: 'automatic-terminal-board',
        frame: finalFrame.frame,
        sample: finalFrame.sample,
        offsetMs: finalFrame.offsetMs,
      } : null,
      policy: 'automatic-terminal-board-only',
    },
    reviewEligible: verified,
    pgn: buildPgn(game, manifest, terminal.result),
  };
  const derivedDirectory = join(directory, 'derived');
  await mkdir(derivedDirectory, { recursive: true, mode: 0o700 });
  const outputPath = join(derivedDirectory, 'reconstruction-' + RECONSTRUCTOR_VERSION + '.json');
  const pgnPath = join(derivedDirectory, 'reconstruction-' + RECONSTRUCTOR_VERSION + '.pgn');
  await writeAtomic(outputPath, JSON.stringify(result, null, 2) + '\n');
  await writeAtomic(pgnPath, result.pgn);
  return { ...result, outputPath, pgnPath };
}

/**
 * Read a cached reconstruction and verify that it still matches the current
 * recognition result, capture manifest and saved PGN. Used by completion-gated
 * consumers such as Game Review.
 */
export async function readReconstructionResult(sessionId, {
  root = companionCaptureRoot(),
} = {}) {
  const loaded = await readRecognitionResult(sessionId, { root });
  const { recognition, manifest, directory } = loaded;
  const outputPath = join(directory, 'derived', 'reconstruction-' + RECONSTRUCTOR_VERSION + '.json');
  const pgnPath = join(directory, 'derived', 'reconstruction-' + RECONSTRUCTOR_VERSION + '.pgn');
  let info;
  try { info = await lstat(outputPath); }
  catch (error) {
    if (error.code === 'ENOENT')
      throw new Error('No reconstruction result found for this session. Run companion reconstruct '
        + sessionId + ' first.');
    throw error;
  }
  if (!info.isFile() || info.isSymbolicLink())
    throw new Error('Reconstruction result is not a regular file.');
  let reconstruction;
  try { reconstruction = JSON.parse(await readFile(outputPath, 'utf8')); }
  catch { throw new Error('Reconstruction result contains invalid JSON.'); }
  if (!reconstruction || reconstruction.schema !== RECONSTRUCTION_SCHEMA
      || reconstruction.reconstructor !== RECONSTRUCTOR_VERSION)
    throw new Error('Unsupported or stale reconstruction result.');
  if (reconstruction.source?.sessionId !== sessionId)
    throw new Error('Reconstruction result belongs to a different capture session.');
  if (reconstruction.source.recognition?.schema !== recognition.schema
      || reconstruction.source.recognition?.recognizer !== recognition.recognizer
      || reconstruction.source.recognition?.createdAtUtc !== recognition.createdAtUtc)
    throw new Error('Reconstruction result is out of date with the recognition result.');
  if (reconstruction.source.capture?.schema !== manifest.schema
      || reconstruction.source.capture?.sampleCount !== manifest.sampleCount
      || reconstruction.source.capture?.changedFrameCount !== manifest.frameCount)
    throw new Error('Reconstruction result metadata does not match the capture manifest.');
  if (!Array.isArray(reconstruction.game?.moves)
      || reconstruction.game?.plyCount !== reconstruction.game.moves.length)
    throw new Error('Reconstruction result has an invalid move list.');
  if (typeof reconstruction.reviewEligible !== 'boolean'
      || typeof reconstruction.completion?.verified !== 'boolean')
    throw new Error('Reconstruction result is missing its completion gate.');
  if (reconstruction.completion.verified) {
    if (!reconstruction.reviewEligible || reconstruction.status !== 'verified-complete'
        || typeof reconstruction.completion.result !== 'string'
        || !reconstruction.completion.evidence)
      throw new Error('Reconstruction result has an inconsistent verified completion gate.');
  } else if (reconstruction.reviewEligible || reconstruction.status !== 'reconstructed-unverified'
      || reconstruction.completion.result !== null || reconstruction.completion.evidence !== null) {
    throw new Error('Reconstruction result has an inconsistent unverified completion gate.');
  }
  let pgnInfo;
  try { pgnInfo = await lstat(pgnPath); }
  catch (error) {
    if (error.code === 'ENOENT')
      throw new Error('Reconstruction PGN file is missing.');
    throw error;
  }
  if (!pgnInfo.isFile() || pgnInfo.isSymbolicLink())
    throw new Error('Reconstruction PGN is not a regular file.');
  const pgn = await readFile(pgnPath, 'utf8');
  if (pgn !== reconstruction.pgn)
    throw new Error('Reconstruction PGN does not match its JSON record.');
  // Re-derive the game, moves, PGN and completion evidence from the current
  // recognized frames. A stale, uncertain or altered frame/placement/PGN must
  // never reach Game Review merely by copying the reconstructed PGN.
  let replay;
  try { replay = replayRecognizedFrames(recognition); }
  catch (error) {
    throw new Error('Reconstruction does not match the current recognized frames: ' + error.message);
  }
  const expectedStatus = replay.verified ? 'verified-complete' : 'reconstructed-unverified';
  const expectedCompletion = {
    verified: replay.verified,
    reason: replay.terminal.reason,
    result: replay.terminal.result,
    evidence: replay.verified ? {
      kind: 'automatic-terminal-board',
      frame: replay.finalFrame.frame,
      sample: replay.finalFrame.sample,
      offsetMs: replay.finalFrame.offsetMs,
    } : null,
    policy: 'automatic-terminal-board-only',
  };
  if (!isDeepStrictEqual(reconstruction.game.moves, replay.moves)
      || reconstruction.game.initialPlacement !== INITIAL_PLACEMENT
      || reconstruction.game.plyCount !== replay.moves.length
      || reconstruction.game.finalPlacement !== placementOf(replay.game)
      || reconstruction.game.finalFen !== replay.game.fen()
      || reconstruction.game.sideToMove !== replay.game.turn())
    throw new Error('Reconstruction moves do not match the current recognized frames.');
  if (!isDeepStrictEqual(reconstruction.frames, {
    savedFrames: recognition.frames.length,
    recognizedFrames: recognition.frames.length,
    uncertainFrames: 0,
    duplicateStatesSkipped: replay.duplicates,
  }))
    throw new Error('Reconstruction frame evidence does not match the current recognized frames.');
  if (!isDeepStrictEqual(reconstruction.completion, expectedCompletion))
    throw new Error('Reconstruction does not independently prove its claimed completion from the recognized frames.');
  if (reconstruction.status !== expectedStatus || reconstruction.reviewEligible !== replay.verified)
    throw new Error('Reconstruction status does not match the current recognized frames.');
  const expectedPgn = buildPgn(replay.game, manifest, replay.terminal.result);
  if (reconstruction.pgn !== expectedPgn)
    throw new Error('Reconstruction PGN does not match the replayed recognized frames.');
  return { reconstruction, manifest, directory, recognition, outputPath, pgnPath };
}
