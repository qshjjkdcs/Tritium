// Deuterium desktop-companion settings, overlay launcher and local capture
// session management. Capture is user-started, local-only and has no network
// or engine dependency. The native overlay performs the screen sampling.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readFile, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LEGACY_COMPANION_SETTINGS_SCHEMA = 'deuterium-companion-settings-v1';
export const COMPANION_SETTINGS_SCHEMA = 'deuterium-companion-settings-v2';
export const CAPTURE_REGION_SCHEMA = 'deuterium-capture-region-v1';
export const CAPTURE_SESSION_SCHEMA = 'deuterium-capture-session-v1';
export const MIN_CAPTURE_SIZE = 32;
export const MAX_CAPTURE_DIMENSION = 16384;
export const MAX_CAPTURE_PIXELS = 32000000;
export const MIN_CAPTURE_INTERVAL_MS = 250;
export const MAX_CAPTURE_INTERVAL_MS = 10000;
export const DEFAULT_CAPTURE_INTERVAL_MS = 1000;
const MAX_CAPTURE_COORDINATE = 1000000;
const CAPTURE_ID = /^capture-\d{8}T\d{6}Z-[a-fA-F0-9]{8}$/;
const CAPTURE_SESSION_KEYS = [
  'schema', 'id', 'status', 'startedAtUtc', 'endedAtUtc', 'region', 'intervalMs',
  'frameCount', 'sampleCount', 'framesFile', 'source', 'analysis', 'failure'
];
const CAPTURE_SOURCES = new Set(['local-screen-region', 'synthetic-self-test']);
const UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export function companionSettingsPath() {
  return join(homedir(), '.deuterium', 'v1', 'companion.json');
}

export function companionCaptureRoot() {
  return join(homedir(), '.deuterium', 'v1', 'companion-captures');
}

export function companionOverlayPath() {
  return fileURLToPath(new URL('./desktop/deuterium-overlay.exe', import.meta.url));
}

export function companionOverlayBuildScript() {
  return fileURLToPath(new URL('./desktop/build.ps1', import.meta.url));
}

export function defaultCompanionSettings() {
  return {
    schema: COMPANION_SETTINGS_SCHEMA,
    enabled: false,
    asset: null,
    monitor: null,
    x: null,
    y: null,
    opacity: 1,
    scale: 1,
    captureRect: null,
    captureIntervalMs: DEFAULT_CAPTURE_INTERVAL_MS,
  };
}

export function validateCaptureRegion(value) {
  const keys = ['x', 'y', 'width', 'height'];
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || Object.keys(value).length !== keys.length || keys.some(key => !(key in value)))
    throw new Error('Unsupported capture region');
  for (const key of keys)
    if (!Number.isSafeInteger(value[key]))
      throw new Error('Capture region ' + key + ' must be an integer');
  if (Math.abs(value.x) > MAX_CAPTURE_COORDINATE || Math.abs(value.y) > MAX_CAPTURE_COORDINATE)
    throw new Error('Capture region position is out of range');
  if (value.width < MIN_CAPTURE_SIZE || value.height < MIN_CAPTURE_SIZE)
    throw new Error('Capture region must be at least ' + MIN_CAPTURE_SIZE + ' x ' + MIN_CAPTURE_SIZE);
  if (value.width > MAX_CAPTURE_DIMENSION || value.height > MAX_CAPTURE_DIMENSION)
    throw new Error('Capture region is too large');
  if (value.width * value.height > MAX_CAPTURE_PIXELS)
    throw new Error('Capture region has too many pixels');
  return value;
}

function validateBaseCompanionFields(value) {
  if (typeof value.enabled !== 'boolean') throw new Error('Companion enabled must be boolean');
  if (value.asset !== null && (typeof value.asset !== 'string' || !value.asset.trim()))
    throw new Error('Companion asset must be a path or null');
  if (value.monitor !== null && (!Number.isSafeInteger(value.monitor) || value.monitor < 1))
    throw new Error('Companion monitor must be a 1-based integer or null');
  for (const key of ['x', 'y'])
    if (value[key] !== null && !Number.isSafeInteger(value[key]))
      throw new Error('Companion ' + key + ' must be an integer or null');
  if (!Number.isFinite(value.opacity) || value.opacity < 0.2 || value.opacity > 1)
    throw new Error('Companion opacity must be in 0.2..1.0');
  if (!Number.isFinite(value.scale) || value.scale < 0.1 || value.scale > 4)
    throw new Error('Companion scale must be in 0.1..4.0');
}

export function validateCompanionSettings(value) {
  const expectedKeys = Object.keys(defaultCompanionSettings());
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || value.schema !== COMPANION_SETTINGS_SCHEMA
      || Object.keys(value).length !== expectedKeys.length
      || expectedKeys.some(key => !(key in value)))
    throw new Error('Unsupported companion settings');
  validateBaseCompanionFields(value);
  if (value.captureRect !== null) validateCaptureRegion(value.captureRect);
  if (!Number.isSafeInteger(value.captureIntervalMs)
      || value.captureIntervalMs < MIN_CAPTURE_INTERVAL_MS
      || value.captureIntervalMs > MAX_CAPTURE_INTERVAL_MS)
    throw new Error('Companion captureIntervalMs must be in ' + MIN_CAPTURE_INTERVAL_MS
      + '..' + MAX_CAPTURE_INTERVAL_MS);
  return value;
}

function migrateLegacyCompanionSettings(value) {
  const legacyKeys = ['schema', 'enabled', 'asset', 'monitor', 'x', 'y', 'opacity', 'scale'];
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || value.schema !== LEGACY_COMPANION_SETTINGS_SCHEMA
      || Object.keys(value).length !== legacyKeys.length
      || legacyKeys.some(key => !(key in value)))
    throw new Error('Unsupported companion settings');
  validateBaseCompanionFields(value);
  return {
    ...value,
    schema: COMPANION_SETTINGS_SCHEMA,
    captureRect: null,
    captureIntervalMs: DEFAULT_CAPTURE_INTERVAL_MS,
  };
}

export async function readCompanionSettings(path = companionSettingsPath()) {
  let text;
  try { text = await readFile(path, 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT') return defaultCompanionSettings();
    throw error;
  }
  let parsed;
  try { parsed = JSON.parse(text); }
  catch { throw new Error('Invalid companion settings JSON'); }
  if (parsed?.schema === LEGACY_COMPANION_SETTINGS_SCHEMA) return migrateLegacyCompanionSettings(parsed);
  return validateCompanionSettings(parsed);
}

export async function writeCompanionSettings(settings, path = companionSettingsPath()) {
  validateCompanionSettings(settings);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temp = path + '.' + randomUUID();
  try {
    await writeFile(temp, JSON.stringify(settings, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    await rename(temp, path);
  } finally {
    await unlink(temp).catch(() => {});
  }
  return path;
}

function captureRectArgument(region) {
  validateCaptureRegion(region);
  return [region.x, region.y, region.width, region.height].join(',');
}

export function companionLaunchArgs(settings, { captureRoot = companionCaptureRoot() } = {}) {
  validateCompanionSettings(settings);
  if (typeof captureRoot !== 'string' || !captureRoot.trim())
    throw new Error('Companion capture root must be a local directory');
  const args = [];
  if (settings.asset) args.push('--asset', settings.asset);
  if (settings.monitor !== null) args.push('--monitor', String(settings.monitor));
  if (settings.x !== null) args.push('--x', String(settings.x));
  if (settings.y !== null) args.push('--y', String(settings.y));
  args.push('--opacity', String(settings.opacity));
  if (settings.scale !== 1) args.push('--scale', String(settings.scale));
  args.push('--capture-root', captureRoot, '--capture-interval-ms', String(settings.captureIntervalMs));
  if (settings.captureRect !== null) args.push('--capture-rect', captureRectArgument(settings.captureRect));
  return args;
}

async function requireRegularFile(path, description) {
  try {
    const info = await stat(path);
    if (!info.isFile()) throw new Error(description + ' is not a regular file: ' + path);
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error(description + ' not found: ' + path);
    throw error;
  }
}

export async function launchCompanion(settings,
  { overlayPath = companionOverlayPath(), captureRoot = companionCaptureRoot() } = {}) {
  validateCompanionSettings(settings);
  if (!settings.enabled) throw new Error('Companion overlay is disabled');
  if (process.platform !== 'win32') throw new Error('The desktop companion overlay is currently Windows-only');
  await requireRegularFile(overlayPath, 'Companion overlay executable');
  if (settings.asset) await requireRegularFile(settings.asset, 'Companion asset');
  const args = companionLaunchArgs(settings, { captureRoot });
  await mkdir(captureRoot, { recursive: true, mode: 0o700 });
  return new Promise((resolvePromise, reject) => {
    const child = spawn(overlayPath, args, { detached: true, stdio: 'ignore', windowsHide: false });
    let settled = false;
    child.once('error', error => {
      if (settled) return;
      settled = true;
      reject(new Error('Could not start companion overlay: ' + error.message));
    });
    child.once('spawn', () => {
      if (settled) return;
      settled = true;
      child.unref();
      resolvePromise({ pid: child.pid, overlayPath, args });
    });
  });
}

export async function runCompanionRegionSelector(outputPath,
  { overlayPath = companionOverlayPath() } = {}) {
  if (process.platform !== 'win32') throw new Error('Capture region selection is currently Windows-only');
  if (typeof outputPath !== 'string' || !outputPath.trim())
    throw new Error('Missing region-selector output path');
  await requireRegularFile(overlayPath, 'Companion overlay executable');
  return new Promise((resolvePromise, reject) => {
    const child = spawn(overlayPath, ['--select-region', outputPath],
      { detached: false, stdio: 'ignore', windowsHide: false });
    let settled = false;
    child.once('error', error => {
      if (settled) return;
      settled = true;
      reject(new Error('Could not start capture region selection: ' + error.message));
    });
    child.once('exit', (code, signal) => {
      if (settled) return;
      settled = true;
      if (code === 0) return resolvePromise();
      if (code === 1) return reject(new Error('Capture region selection was cancelled'));
      reject(new Error('Capture region selection failed'
        + (code === null ? (signal ? ' (' + signal + ')' : '') : ' (exit ' + code + ')')));
    });
  });
}

export async function readCaptureRegionFile(path) {
  let text;
  try { text = await readFile(path, 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT') throw new Error('Capture region file was not created');
    throw error;
  }
  let parsed;
  try { parsed = JSON.parse(text); }
  catch { throw new Error('Invalid capture region JSON'); }
  const keys = ['schema', 'x', 'y', 'width', 'height'];
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)
      || parsed.schema !== CAPTURE_REGION_SCHEMA
      || Object.keys(parsed).length !== keys.length || keys.some(key => !(key in parsed)))
    throw new Error('Unsupported capture region');
  return validateCaptureRegion({ x: parsed.x, y: parsed.y, width: parsed.width, height: parsed.height });
}

function isUtcTimestamp(value) {
  return typeof value === 'string' && UTC_PATTERN.test(value) && Number.isFinite(Date.parse(value));
}

export function validateCaptureSession(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || Object.keys(value).length !== CAPTURE_SESSION_KEYS.length
      || CAPTURE_SESSION_KEYS.some(key => !(key in value)))
    throw new Error('Unsupported capture session');
  if (value.schema !== CAPTURE_SESSION_SCHEMA) throw new Error('Unsupported capture session schema');
  if (typeof value.id !== 'string' || !CAPTURE_ID.test(value.id))
    throw new Error('Invalid capture session id');
  if (!['recording', 'complete', 'failed'].includes(value.status))
    throw new Error('Invalid capture session status');
  if (!isUtcTimestamp(value.startedAtUtc)) throw new Error('Invalid capture start timestamp');
  validateCaptureRegion(value.region);
  if (!Number.isSafeInteger(value.intervalMs)
      || value.intervalMs < MIN_CAPTURE_INTERVAL_MS || value.intervalMs > MAX_CAPTURE_INTERVAL_MS)
    throw new Error('Invalid capture interval');
  if (!Number.isSafeInteger(value.frameCount) || value.frameCount < 0
      || !Number.isSafeInteger(value.sampleCount) || value.sampleCount < value.frameCount)
    throw new Error('Invalid capture frame counts');
  if (value.framesFile !== 'frames.jsonl') throw new Error('Unsupported capture frame log');
  if (!CAPTURE_SOURCES.has(value.source)) throw new Error('Unsupported capture source');
  if (value.analysis !== 'not-run') throw new Error('Unsupported capture analysis state');
  if (value.status === 'recording') {
    if (value.endedAtUtc !== null || value.failure !== null)
      throw new Error('Recording capture must not have an end state');
  } else {
    if (!isUtcTimestamp(value.endedAtUtc)) throw new Error('Invalid capture end timestamp');
    if (Date.parse(value.endedAtUtc) < Date.parse(value.startedAtUtc))
      throw new Error('Capture end precedes its start');
    if (value.status === 'failed') {
      if (typeof value.failure !== 'string' || !value.failure.trim())
        throw new Error('Failed capture must record a reason');
    } else if (value.failure !== null) {
      throw new Error('Complete capture must not record a failure');
    }
  }
  return value;
}

export async function readCaptureSession(id, { root = companionCaptureRoot() } = {}) {
  const directory = captureSessionPath(id, { root });
  const directoryInfo = await lstat(directory);
  if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink())
    throw new Error('Capture session is not a regular directory: ' + id);
  const manifestPath = join(directory, 'session.json');
  const manifestInfo = await lstat(manifestPath);
  if (!manifestInfo.isFile() || manifestInfo.isSymbolicLink())
    throw new Error('Capture session manifest is not a regular file: ' + id);
  let parsed;
  try { parsed = JSON.parse(await readFile(manifestPath, 'utf8')); }
  catch { throw new Error('Invalid capture session JSON: ' + id); }
  validateCaptureSession(parsed);
  if (parsed.id !== id) throw new Error('Capture session id does not match its directory');
  return parsed;
}

export function captureSessionPath(id, { root = companionCaptureRoot() } = {}) {
  if (typeof id !== 'string' || !CAPTURE_ID.test(id)) throw new Error('Invalid capture session id');
  const rootPath = resolve(root);
  const directory = join(rootPath, id);
  if (dirname(directory) !== rootPath) throw new Error('Invalid capture session path');
  return directory;
}

export async function listCaptureSessions({ root = companionCaptureRoot() } = {}) {
  let entries;
  try { entries = await readdir(root, { withFileTypes: true }); }
  catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const sessions = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !CAPTURE_ID.test(entry.name)) continue;
    sessions.push(await readCaptureSession(entry.name, { root }));
  }
  sessions.sort((a, b) => b.startedAtUtc.localeCompare(a.startedAtUtc) || b.id.localeCompare(a.id));
  return sessions;
}

const SESSION_LOCK_DIRECTORY = '.session-locks';

function processAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code === 'EPERM'; }
}

async function sessionLockIsStale(lockPath) {
  let text, info;
  try {
    [text, info] = await Promise.all([readFile(lockPath, 'utf8'), stat(lockPath)]);
  } catch (error) {
    if (error.code === 'ENOENT') return true;
    return false;
  }
  try {
    const parsed = JSON.parse(text);
    if (parsed && Number.isSafeInteger(parsed.pid) && parsed.pid > 0)
      return !processAlive(parsed.pid);
  } catch { /* newly created or corrupt lock marker */ }
  return Date.now() - info.mtimeMs > 30000;
}

/**
 * Hold a per-session exclusive marker across async work so deletion and
 * derived-artifact publication cannot interleave across servers, CLI launches
 * or writer processes. Markers live beside session directories under the
 * capture root (ignored by listCaptureSessions) and are removed when the task
 * settles; stale markers from exited processes are recovered.
 */
export async function withCaptureSessionLock(sessionId, task, {
  root = companionCaptureRoot(),
} = {}) {
  if (typeof task !== 'function') throw new Error('Session lock requires a task function');
  captureSessionPath(sessionId, { root });
  const lockDirectory = join(resolve(root), SESSION_LOCK_DIRECTORY);
  await mkdir(lockDirectory, { recursive: true, mode: 0o700 });
  const lockPath = join(lockDirectory, sessionId + '.lock');
  for (;;) {
    let handle = null;
    try {
      handle = await open(lockPath, 'wx', 0o600);
      await handle.writeFile(JSON.stringify({
        pid: process.pid, createdAtUtc: new Date().toISOString(),
      }) + '\n');
      await handle.close();
      handle = null;
      break;
    } catch (error) {
      if (handle) await handle.close().catch(() => {});
      if (error.code !== 'EEXIST') throw error;
      if (await sessionLockIsStale(lockPath)) {
        await unlink(lockPath).catch(() => {});
        continue;
      }
      throw new Error('Capture session is busy: ' + sessionId
        + '. Retry after the in-progress action finishes.');
    }
  }
  try {
    return await task();
  } finally {
    await unlink(lockPath).catch(() => {});
  }
}

export async function deleteCaptureSession(id, { root = companionCaptureRoot() } = {}) {
  return withCaptureSessionLock(id, async () => {
    const directory = captureSessionPath(id, { root });
    const info = await lstat(directory);
    if (!info.isDirectory() || info.isSymbolicLink())
      throw new Error('Capture session is not a removable regular directory: ' + id);
    const manifest = await readCaptureSession(id, { root });
    if (manifest.status === 'recording')
      throw new Error('Cannot delete capture session while it is recording: ' + id);
    await rm(directory, { recursive: true, force: false });
    return { id, deleted: true };
  }, { root });
}
