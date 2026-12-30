// Deuterium desktop-companion settings and overlay launcher.
// The overlay is Windows-only and opt-in. No capture or analysis is performed
// by this module; the first overlay slice only displays placeholder/custom art.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const COMPANION_SETTINGS_SCHEMA = 'deuterium-companion-settings-v1';

export function companionSettingsPath() {
  return join(homedir(), '.deuterium', 'v1', 'companion.json');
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
  };
}

export function validateCompanionSettings(value) {
  const expectedKeys = Object.keys(defaultCompanionSettings());
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || value.schema !== COMPANION_SETTINGS_SCHEMA
      || Object.keys(value).length !== expectedKeys.length
      || expectedKeys.some(key => !(key in value)))
    throw new Error('Unsupported companion settings');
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
  return value;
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

export function companionLaunchArgs(settings) {
  validateCompanionSettings(settings);
  const args = [];
  if (settings.asset) args.push('--asset', settings.asset);
  if (settings.monitor !== null) args.push('--monitor', String(settings.monitor));
  if (settings.x !== null) args.push('--x', String(settings.x));
  if (settings.y !== null) args.push('--y', String(settings.y));
  args.push('--opacity', String(settings.opacity));
  if (settings.scale !== 1) args.push('--scale', String(settings.scale));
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

export async function launchCompanion(settings, { overlayPath = companionOverlayPath() } = {}) {
  validateCompanionSettings(settings);
  if (!settings.enabled) throw new Error('Companion overlay is disabled');
  if (process.platform !== 'win32') throw new Error('The desktop companion overlay is currently Windows-only');
  await requireRegularFile(overlayPath, 'Companion overlay executable');
  if (settings.asset) await requireRegularFile(settings.asset, 'Companion asset');
  const args = companionLaunchArgs(settings);
  return new Promise((resolve, reject) => {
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
      resolve({ pid: child.pid, overlayPath, args });
    });
  });
}
