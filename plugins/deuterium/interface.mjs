// SPDX-License-Identifier: GPL-3.0-only
// Local-only unified Deuterium companion/capture/review control interface.
// It binds to 127.0.0.1, serves a self-contained page (separate JS/CSS so the
// page can use a strict CSP) and a same-origin JSON API that reuses the
// existing companion, recognition, reconstruction and completion-gated review
// modules. It never uploads data, never serves raw capture PNGs, never starts
// capture by itself, and never connects an engine before the completion gate
// has been independently re-proved by capture-review.mjs.
import http from 'node:http';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, mkdir, readFile, readdir, unlink } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  captureSessionPath, companionCaptureRoot, companionOverlayPath,
  companionSettingsPath, deleteCaptureSession, launchCompanion,
  listCaptureSessions, readCaptureRegionFile, readCaptureSession, readCompanionSettings,
  runCompanionRegionSelector, validateCompanionSettings,
  writeCompanionSettings,
} from './companion.mjs';
import { readRecognitionResult, recognizeCaptureSession } from './recognition.mjs';
import { readReconstructionResult, reconstructCaptureSession } from './reconstruction.mjs';
import {
  CAPTURE_REVIEWER_VERSION, CAPTURE_REVIEW_SCHEMA,
  prepareCaptureReview, reviewCaptureSession,
} from './capture-review.mjs';
import { connect as defaultConnect } from './engine.mjs';
import { defaultAnalysisCacheRoot } from './analysis-cache.mjs';
import { profilePath as defaultProfilePath, readProfile, update } from './model.mjs';

export const INTERFACE_STATUS_SCHEMA = 'deuterium-interface-status-v1';
export const INTERFACE_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; "
  + "img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const PAGE_DIRECTORY = fileURLToPath(new URL('.', import.meta.url));
const MAX_BODY_BYTES = 65536;
const REVIEW_ID = /^[a-f0-9]{16}$/;
const sha256 = text => createHash('sha256').update(text).digest('hex');
const SETTINGS_PATCH_KEYS = ['asset', 'monitor', 'x', 'y', 'opacity', 'scale', 'captureIntervalMs'];
const REVIEW_FILE_PATTERN = new RegExp('^review-'
  + CAPTURE_REVIEWER_VERSION.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-([a-f0-9]{16})\\.json$');
const PAGE_FILES = {
  '/': ['interface.html', 'text/html; charset=utf-8'],
  '/index.html': ['interface.html', 'text/html; charset=utf-8'],
  '/interface.js': ['interface.js', 'text/javascript; charset=utf-8'],
  '/interface.css': ['interface.css', 'text/css; charset=utf-8'],
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

async function readJsonBody(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk.toString('utf8');
    if (raw.length > MAX_BODY_BYTES) throw new HttpError(413, 'Request too large');
  }
  let body;
  try { body = raw ? JSON.parse(raw) : {}; }
  catch { throw new HttpError(400, 'Invalid JSON request'); }
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new HttpError(400, 'Invalid request');
  return body;
}

function validateLocalAssetPath(value, platform) {
  if (value === null) return null;
  if (typeof value !== 'string' || !value.trim())
    throw new HttpError(400, 'Companion asset must be an absolute local path or null');
  const text = value.trim();
  if (text.includes('\0'))
    throw new HttpError(400, 'Companion asset path is invalid');
  if (text.startsWith('\\\\') || text.startsWith('//'))
    throw new HttpError(400, 'Companion asset must be a local file path, not a network or UNC path');
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(text) && !/^[a-zA-Z]:[\\/]/.test(text))
    throw new HttpError(400, 'Companion asset must be a local file path, not a URL or device path');
  if (platform === 'win32') {
    if (!/^[A-Za-z]:[\\/]/.test(text))
      throw new HttpError(400, 'Companion asset must be an absolute local path');
  } else if (!text.startsWith('/')) {
    throw new HttpError(400, 'Companion asset must be an absolute local path');
  }
  return text;
}

async function resolveAssetPath(value, platform) {
  const asset = validateLocalAssetPath(value, platform);
  if (asset === null) return null;
  let info;
  try { info = await lstat(asset); }
  catch (error) {
    if (error.code === 'ENOENT') throw new HttpError(400, 'Companion asset not found: ' + asset);
    throw error;
  }
  if (info.isSymbolicLink())
    throw new HttpError(400, 'Companion asset must be a regular local file, not a symbolic link: ' + asset);
  if (!info.isFile()) throw new HttpError(400, 'Companion asset is not a file: ' + asset);
  return asset;
}

function rejectUnknownFields(body, allowed, label) {
  for (const key of Object.keys(body))
    if (!allowed.includes(key))
      throw new HttpError(400, 'Unsupported ' + label + ' field: ' + key);
}

function tokenMatches(provided, expected) {
  if (typeof provided !== 'string' || !provided) return false;
  const left = Buffer.from(provided, 'utf8');
  const right = Buffer.from(expected, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
}

function missingArtifact(message) {
  return /No (?:recognition|reconstruction) result found/.test(message);
}

function lessonSummary(lesson) {
  return {
    ply: lesson.ply ?? null,
    played: lesson.played ?? null,
    topic: lesson.topic ?? null,
    kind: lesson.kind ?? null,
    line: Array.isArray(lesson.line) ? lesson.line : [],
    exercise: lesson.exercise ?? null,
    prior: lesson.prior ? {
      games: lesson.prior.games ?? null,
      risk: lesson.prior.risk ?? null,
      repeated: lesson.prior.repeated ?? null,
      hint: lesson.prior.hint ?? null,
    } : null,
  };
}

function reviewListEntry(sessionId, directory, reviewId, parsed, currentPgnSha256) {
  const historical = !(currentPgnSha256 !== null
    && parsed.source?.pgnSha256 === currentPgnSha256);
  return {
    reviewId,
    createdAtUtc: parsed.createdAtUtc,
    side: parsed.analysis?.side ?? null,
    depth: parsed.analysis?.depth ?? null,
    full: parsed.analysis?.full ?? null,
    personalization: parsed.analysis?.personalization ?? {
      mode: 'none', historyGames: 0, historySha256: null,
    },
    cache: parsed.analysis?.cache ?? null,
    engineName: parsed.engine?.name ?? null,
    engineVersion: parsed.engine?.version ?? null,
    counts: parsed.report?.counts ?? {},
    decisionCount: parsed.report?.decisions ?? null,
    lessons: Array.isArray(parsed.report?.lessons)
      ? parsed.report.lessons.map(lessonSummary) : [],
    historical,
    current: !historical,
    htmlUrl: '/api/captures/' + sessionId + '/review/' + reviewId + '/html',
    htmlAvailable: existsSync(join(directory, 'derived',
      'review-' + CAPTURE_REVIEWER_VERSION + '-' + reviewId + '.html')),
  };
}

async function summarizeSession(session, context) {
  const directory = captureSessionPath(session.id, { root: context.captureRoot });
  let recognition;
  let reconstruction;
  if (session.status !== 'complete') {
    recognition = { status: 'missing', detail: null };
    reconstruction = { status: 'missing', detail: null };
  } else {
    try {
      const loaded = await readRecognitionResult(session.id, { root: context.captureRoot });
      recognition = {
        status: 'available',
        recognizer: loaded.recognition.recognizer,
        createdAtUtc: loaded.recognition.createdAtUtc,
        summary: loaded.recognition.summary,
      };
    } catch (error) {
      recognition = {
        status: missingArtifact(error.message) ? 'missing' : 'invalid',
        detail: missingArtifact(error.message) ? null : error.message,
      };
    }
    try {
      const loaded = await readReconstructionResult(session.id, { root: context.captureRoot });
      const record = loaded.reconstruction;
      reconstruction = {
        status: 'available',
        createdAtUtc: record.createdAtUtc,
        state: record.status,
        reviewEligible: record.reviewEligible === true,
        completion: record.completion,
        plyCount: record.game?.plyCount ?? null,
        pgn: record.pgn,
      };
    } catch (error) {
      reconstruction = {
        status: missingArtifact(error.message) ? 'missing' : 'invalid',
        detail: missingArtifact(error.message) ? null : error.message,
      };
    }
  }
  const reviews = [];
  let names = [];
  try { names = await readdir(join(directory, 'derived')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const currentPgnSha256 = reconstruction.status === 'available'
    && reconstruction.reviewEligible === true && typeof reconstruction.pgn === 'string'
    ? sha256(reconstruction.pgn) : null;
  for (const name of names.sort()) {
    const match = REVIEW_FILE_PATTERN.exec(name);
    if (!match) continue;
    const reviewId = match[1];
    try {
      const parsed = JSON.parse(await readFile(join(directory, 'derived', name), 'utf8'));
      if (!parsed || parsed.schema !== CAPTURE_REVIEW_SCHEMA || parsed.reviewId !== reviewId)
        throw new Error('Unsupported review record');
      reviews.push(reviewListEntry(session.id, directory, reviewId, parsed, currentPgnSha256));
    } catch (error) {
      reviews.push({ reviewId, error: error.message });
    }
  }
  reviews.sort((a, b) => String(a.createdAtUtc ?? '').localeCompare(String(b.createdAtUtc ?? ''))
    || String(a.reviewId ?? '').localeCompare(String(b.reviewId ?? '')));
  return {
    id: session.id,
    status: session.status,
    startedAtUtc: session.startedAtUtc,
    endedAtUtc: session.endedAtUtc,
    region: session.region,
    intervalMs: session.intervalMs,
    frameCount: session.frameCount,
    sampleCount: session.sampleCount,
    source: session.source,
    derived: { recognition, reconstruction, reviews },
  };
}

async function buildStatus(context) {
  let settings = null;
  let settingsError = null;
  try { settings = await readCompanionSettings(context.settingsPath); }
  catch (error) { settingsError = error.message; }
  let captures = [];
  let capturesError = null;
  try {
    const sessions = await listCaptureSessions({ root: context.captureRoot });
    for (const session of sessions) captures.push(await summarizeSession(session, context));
  } catch (error) { capturesError = error.message; }
  return {
    schema: INTERFACE_STATUS_SCHEMA,
    platform: context.platform,
    overlayBuilt: existsSync(context.overlayPath),
    engineConfigured: Boolean(context.enginePath),
    settingsPath: context.settingsPath,
    captureRoot: context.captureRoot,
    settings,
    settingsError,
    captures,
    capturesError,
    privacy: { localOnly: true, uploads: false, activeGameAdvice: false, captureOptIn: true },
  };
}

async function handleSettingsAction(body, context, handleAction) {
  const action = body.action;
  if (!['enable', 'disable', 'update', 'select-region', 'clear-region', 'run'].includes(action))
    throw new HttpError(400, 'Unsupported settings action');
  const current = await readCompanionSettings(context.settingsPath);
  const write = async next => {
    validateCompanionSettings(next);
    await writeCompanionSettings(next, context.settingsPath);
    return { settings: next, settingsPath: context.settingsPath };
  };
  if (action === 'disable') return write({ ...current, enabled: false });
  if (action === 'run') {
    if (!current.enabled) throw new HttpError(409, 'Companion overlay is disabled');
    return handleAction(async () => {
      const launched = await context.launchOverlay(current,
        { overlayPath: context.overlayPath, captureRoot: context.captureRoot });
      return {
        started: true, pid: launched.pid,
        overlayPath: launched.overlayPath ?? context.overlayPath,
        captureRoot: context.captureRoot,
      };
    });
  }
  if (action === 'select-region') {
    return handleAction(async () => {
      const directory = dirname(context.settingsPath);
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const temporary = join(directory, 'region-' + randomUUID() + '.json');
      try {
        await context.selectRegion(temporary);
        const captureRect = await readCaptureRegionFile(temporary);
        const latest = await readCompanionSettings(context.settingsPath);
        return await write({ ...latest, captureRect });
      } finally {
        await unlink(temporary).catch(() => {});
      }
    });
  }
  if (action === 'clear-region') return write({ ...current, captureRect: null });
  if (action === 'enable' && body.consent !== true)
    throw new HttpError(400, 'Enabling the companion requires explicit consent');
  const allowed = ['action', ...SETTINGS_PATCH_KEYS,
    ...(action === 'enable' ? ['consent'] : [])];
  rejectUnknownFields(body, allowed, 'settings');
  const next = { ...current };
  for (const key of SETTINGS_PATCH_KEYS)
    if (key in body) next[key] = body[key];
  if ('asset' in body) next.asset = await resolveAssetPath(body.asset, context.platform);
  if (action === 'enable') next.enabled = true;
  return write(next);
}

async function handleCaptureAction(body, context, handleAction) {
  const action = body.action;
  if (!['delete', 'recognize', 'reconstruct', 'review'].includes(action))
    throw new HttpError(400, 'Unsupported capture action');
  const allowedFields = {
    delete: ['action', 'id', 'confirm'],
    recognize: ['action', 'id', 'orientation'],
    reconstruct: ['action', 'id'],
    review: ['action', 'id', 'side', 'depth', 'full', 'profile', 'consent'],
  };
  rejectUnknownFields(body, allowedFields[action], 'capture');
  const id = body.id;
  if (typeof id !== 'string' || !id) throw new HttpError(400, 'Specify a capture session id');
  captureSessionPath(id, { root: context.captureRoot });
  if (action === 'delete') {
    if (body.confirm !== true)
      throw new HttpError(400, 'Capture deletion requires explicit confirmation');
    return handleAction(async () => deleteCaptureSession(id, { root: context.captureRoot }));
  }
  if (action === 'recognize') {
    const orientation = body.orientation ?? 'auto';
    if (!['auto', 'w', 'b'].includes(orientation))
      throw new HttpError(400, 'orientation must be auto, w or b');
    return handleAction(async () => {
      const result = await recognizeCaptureSession(id, { root: context.captureRoot, orientation });
      return {
        id, schema: result.schema, recognizer: result.recognizer,
        createdAtUtc: result.createdAtUtc, scope: result.scope,
        summary: result.summary, outputPath: result.outputPath,
      };
    });
  }
  if (action === 'reconstruct') {
    return handleAction(async () => {
      const result = await reconstructCaptureSession(id, { root: context.captureRoot });
      return {
        id, schema: result.schema, reconstructor: result.reconstructor,
        createdAtUtc: result.createdAtUtc, status: result.status,
        reviewEligible: result.reviewEligible, completion: result.completion,
        plyCount: result.game?.plyCount ?? null, pgn: result.pgn,
        outputPath: result.outputPath, pgnPath: result.pgnPath,
      };
    });
  }
  if (!['w', 'b'].includes(body.side))
    throw new HttpError(400, 'Review requires side w or b');
  const depth = body.depth === undefined ? 6 : body.depth;
  if (!Number.isInteger(depth) || depth < 4 || depth > 10)
    throw new HttpError(400, 'Review depth must be an integer from 4 to 10');
  const full = body.full === undefined ? false : body.full;
  if (typeof full !== 'boolean')
    throw new HttpError(400, 'Review full flag must be boolean');
  const hasProfile = body.profile !== undefined && body.profile !== null && body.profile !== '';
  if (hasProfile && typeof body.profile !== 'string')
    throw new HttpError(400, 'Invalid profile alias');
  if (hasProfile !== (body.consent === true))
    throw new HttpError(400, 'Personalization requires both a profile alias and consent');
  const profileFile = hasProfile ? context.resolveProfilePath(body.profile) : null;
  if (!context.enginePath)
    throw new HttpError(409, 'Review engine is not configured. Restart the interface with --engine PATH.');
  return handleAction(async () => {
    // Completion gate is re-proved before any engine process is connected.
    await prepareCaptureReview(id, { root: context.captureRoot });
    const engine = await context.connectEngine(context.enginePath);
    try {
      const profile = profileFile ? await readProfile(profileFile) : { games: [] };
      const reviewed = await reviewCaptureSession(engine, id, {
        root: context.captureRoot, side: body.side, depth, profile, full,
        cacheRoot: context.cacheRoot,
      });
      if (profileFile)
        reviewed.review.profileStorage = (await context.updateProfile(profileFile, reviewed.game))
          ? 'saved' : 'duplicate';
      const htmlUrl = '/api/captures/' + id + '/review/' + reviewed.review.reviewId + '/html';
      return { id, review: { ...reviewed.review, htmlUrl } };
    } finally {
      try { engine.close(); } catch { /* engine cleanup is best-effort */ }
    }
  });
}

async function readReviewHtml(context, id, reviewId) {
  if (!REVIEW_ID.test(reviewId)) throw new HttpError(400, 'Invalid review id');
  const directory = join(captureSessionPath(id, { root: context.captureRoot }), 'derived');
  const path = join(directory,
    'review-' + CAPTURE_REVIEWER_VERSION + '-' + reviewId + '.html');
  let info;
  try { info = await lstat(path); }
  catch (error) {
    if (error.code === 'ENOENT') throw new HttpError(404, 'Review HTML not found');
    throw error;
  }
  if (!info.isFile() || info.isSymbolicLink())
    throw new HttpError(404, 'Review HTML not found');
  return readFile(path, 'utf8');
}

async function readReviewRecord(context, sessionId, reviewId) {
  if (!REVIEW_ID.test(reviewId)) throw new HttpError(400, 'Invalid review id');
  const directory = join(captureSessionPath(sessionId, { root: context.captureRoot }), 'derived');
  const path = join(directory, 'review-' + CAPTURE_REVIEWER_VERSION + '-' + reviewId + '.json');
  let info;
  try { info = await lstat(path); }
  catch (error) {
    if (error.code === 'ENOENT') throw new HttpError(404, 'Review record not found');
    throw error;
  }
  if (!info.isFile() || info.isSymbolicLink()) throw new HttpError(404, 'Review record not found');
  let parsed;
  try { parsed = JSON.parse(await readFile(path, 'utf8')); }
  catch { throw new HttpError(409, 'Invalid review record'); }
  if (!parsed || parsed.schema !== CAPTURE_REVIEW_SCHEMA || parsed.reviewId !== reviewId)
    throw new HttpError(409, 'Unsupported review record');
  return parsed;
}

async function listReviews(context, sessionId) {
  const session = await readCaptureSession(sessionId, { root: context.captureRoot });
  const summary = await summarizeSession(session, context);
  return { schema: 'deuterium-review-history-v1', sessionId,
    reviews: summary.derived.reviews, newEngineAnalysis: false };
}

function reviewComparison(sessionId, leftId, left, rightId, right) {
  const none = { mode: 'none', historyGames: 0, historySha256: null };
  const fieldValues = {
    engine: [left.engine ?? null, right.engine ?? null],
    personalization: [left.analysis?.personalization ?? none, right.analysis?.personalization ?? none],
    side: [left.analysis?.side ?? null, right.analysis?.side ?? null],
    depth: [left.analysis?.depth ?? null, right.analysis?.depth ?? null],
    full: [left.analysis?.full ?? null, right.analysis?.full ?? null],
    cache: [left.analysis?.cache ?? null, right.analysis?.cache ?? null],
    counts: [left.report?.counts ?? {}, right.report?.counts ?? {}],
    decisions: [left.report?.decisions ?? null, right.report?.decisions ?? null],
  };
  const changed = Object.keys(fieldValues).filter(key =>
    JSON.stringify(fieldValues[key][0]) !== JSON.stringify(fieldValues[key][1]));
  const details = Object.fromEntries(Object.entries(fieldValues)
    .map(([key, [leftValue, rightValue]]) => [key, { left: leftValue, right: rightValue }]));
  const leftLessons = (left.report?.lessons ?? []).map(lessonSummary);
  const rightLessons = (right.report?.lessons ?? []).map(lessonSummary);
  const keyOf = lesson => [lesson.ply, lesson.played, lesson.topic].join('|');
  const leftMap = new Map(leftLessons.map(lesson => [keyOf(lesson), lesson]));
  const rightMap = new Map(rightLessons.map(lesson => [keyOf(lesson), lesson]));
  const added = rightLessons.filter(lesson => !leftMap.has(keyOf(lesson)));
  const removed = leftLessons.filter(lesson => !rightMap.has(keyOf(lesson)));
  const changedLessons = [];
  for (const lesson of leftLessons) {
    const counterpart = rightMap.get(keyOf(lesson));
    if (counterpart && JSON.stringify(lesson) !== JSON.stringify(counterpart))
      changedLessons.push({ ply: lesson.ply, played: lesson.played, topic: lesson.topic,
        before: lesson, after: counterpart });
  }
  return {
    schema: 'deuterium-review-diff-v1',
    sessionId,
    left: { reviewId: leftId, createdAtUtc: left.createdAtUtc ?? null },
    right: { reviewId: rightId, createdAtUtc: right.createdAtUtc ?? null },
    changed,
    details,
    lessons: { added, removed, changed: changedLessons },
    newEngineAnalysis: false,
  };
}

async function compareReviews(context, sessionId, leftId, rightId) {
  captureSessionPath(sessionId, { root: context.captureRoot });
  if (!leftId || !rightId)
    throw new HttpError(400, 'Compare requires left and right review ids');
  const left = await readReviewRecord(context, sessionId, leftId);
  const right = await readReviewRecord(context, sessionId, rightId);
  return reviewComparison(sessionId, leftId, left, rightId, right);
}

async function handleRequest(req, res, context, handleAction) {
  try {
    const url = new URL(req.url, 'http://localhost');
    const host = req.headers.host;
    const port = req.socket.localPort;
    if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(host))
      throw new HttpError(403, 'Local access required');
    if (req.method === 'GET' && PAGE_FILES[url.pathname]) {
      const [file, type] = PAGE_FILES[url.pathname];
      let text = await readFile(join(context.pageDirectory, file), 'utf8');
      if (file === 'interface.html')
        text = text.replaceAll('__DEUTERIUM_SESSION__', context.sessionSecret);
      res.writeHead(200, {
        'Content-Type': type, 'Content-Security-Policy': INTERFACE_CSP,
        'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'no-store',
      });
      res.end(text);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/status') {
      return sendJson(res, 200, await buildStatus(context));
    }
    const reviewHtml = /^\/api\/captures\/([^/]+)\/review\/([a-f0-9]{16})\/html$/.exec(url.pathname);
    if (req.method === 'GET' && reviewHtml) {
      const text = await readReviewHtml(context, reviewHtml[1], reviewHtml[2]);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; "
          + "script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
        'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'no-store',
      });
      res.end(text);
      return;
    }
    const reviewCompare = /^\/api\/captures\/([^/]+)\/reviews\/compare$/.exec(url.pathname);
    if (req.method === 'GET' && reviewCompare) {
      return sendJson(res, 200, await compareReviews(context, reviewCompare[1],
        url.searchParams.get('left'), url.searchParams.get('right')));
    }
    const reviewList = /^\/api\/captures\/([^/]+)\/reviews$/.exec(url.pathname);
    if (req.method === 'GET' && reviewList) {
      return sendJson(res, 200, await listReviews(context, reviewList[1]));
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const contentType = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (req.headers.origin !== `http://${host}` || contentType !== 'application/json')
        throw new HttpError(403, 'Use the local Deuterium interface page');
      if (!tokenMatches(req.headers['x-deuterium-session'], context.sessionSecret))
        throw new HttpError(403, 'Missing or invalid interface session token');
      const body = await readJsonBody(req);
      if (url.pathname === '/api/settings')
        return sendJson(res, 200, await handleSettingsAction(body, context, handleAction));
      if (url.pathname === '/api/captures')
        return sendJson(res, 200, await handleCaptureAction(body, context, handleAction));
      throw new HttpError(404, 'Not found');
    }
    throw new HttpError(404, 'Not found');
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 409;
    try {
      if (!res.headersSent) sendJson(res, status, { error: error.message });
      else res.end();
    } catch { /* response already closed */ }
  }
}

export function createInterfaceServer(options = {}) {
  const sessionSecret = options.sessionSecret ?? randomBytes(32).toString('base64url');
  if (typeof sessionSecret !== 'string' || !/^[A-Za-z0-9_-]{16,}$/.test(sessionSecret))
    throw new Error('Interface session secret must be 16+ URL-safe characters');
  let enginePath = options.enginePath ?? null;
  if (enginePath !== null) {
    if (typeof enginePath !== 'string' || !enginePath.trim())
      throw new Error('Interface review engine path must be a non-empty path or null');
    enginePath = resolve(enginePath);
  }
  const context = {
    settingsPath: options.settingsPath ?? companionSettingsPath(),
    captureRoot: options.captureRoot ?? companionCaptureRoot(),
    overlayPath: options.overlayPath ?? companionOverlayPath(),
    cacheRoot: options.cacheRoot ?? defaultAnalysisCacheRoot(),
    enginePath,
    sessionSecret,
    platform: options.platform ?? process.platform,
    launchOverlay: options.launchOverlay ?? launchCompanion,
    selectRegion: options.selectRegion ?? runCompanionRegionSelector,
    connectEngine: options.connectEngine ?? defaultConnect,
    resolveProfilePath: options.resolveProfilePath ?? defaultProfilePath,
    updateProfile: options.updateProfile ?? update,
    pageDirectory: options.pageDirectory ?? PAGE_DIRECTORY,
  };
  let actionBusy = false;
  const handleAction = async task => {
    if (actionBusy) throw new HttpError(409, 'Another interface action is already in progress');
    actionBusy = true;
    try { return await task(); }
    finally { actionBusy = false; }
  };
  return http.createServer((req, res) => {
    handleRequest(req, res, context, handleAction).catch(() => {
      try {
        if (!res.headersSent) sendJson(res, 500, { error: 'Interface request failed' });
        else res.end();
      } catch { /* response already closed */ }
    });
  });
}

export function startInterfaceServer({ port = 0, host = '127.0.0.1', ...options } = {}) {
  if (host !== '127.0.0.1') throw new Error('The Deuterium interface only listens on 127.0.0.1');
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new Error('Interface port must be an integer from 0 to 65535');
  const server = createInterfaceServer(options);
  return new Promise((resolvePromise, reject) => {
    const onError = error => reject(error);
    server.once('error', onError);
    server.listen(port, host, () => {
      server.removeListener('error', onError);
      const actual = server.address().port;
      const url = 'http://127.0.0.1:' + actual + '/';
      let closed = false;
      const close = () => new Promise((done, fail) => {
        if (closed) return done();
        closed = true;
        server.close(error => error ? fail(error) : done());
        server.closeAllConnections?.();
      });
      resolvePromise({ server, port: actual, url, close });
    });
  });
}
