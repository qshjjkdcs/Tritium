import { positions } from './positions.mjs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

export const topics = ['opening', 'middlegame', 'endgame', 'finish', 'defend'];
const directory = join(homedir(), '.deuterium', 'v1');

export function profilePath(id) {
  if (!/^[a-z0-9_-]{1,48}$/.test(id)) throw new Error('Use a lowercase local alias');
  return join(directory, 'player-' + id + '.json');
}

export function validateDrills(entries) {
  if (!Array.isArray(entries)) throw new Error('Invalid drill history');
  const seen = new Map();
  for (const e of entries) {
    if (!positions.some(p => p.id === e.id) || !Number.isSafeInteger(e.day) || e.day < 0 || e.day > 1000000 ||
        (seen.get(e.id) ?? -1) >= e.day || !['pass','miss','assisted'].includes(e.result))
      throw new Error('Invalid drill evidence');
    seen.set(e.id, e.day);
  }
}

export function validate(data) {
  if (data?.schema !== 1 || !Array.isArray(data.games)) throw new Error('Unsupported profile');
  if (data.drills !== undefined) validateDrills(data.drills);
  const ids = new Set();
  for (const { id, evidence } of data.games) {
    if (!/^[a-f0-9]{64}$/.test(id) || ids.has(id) || !evidence || Array.isArray(evidence)
        || typeof evidence !== 'object' || Object.entries(evidence).some(([k, v]) =>
          !topics.includes(k) || !Number.isFinite(v) || v < 0 || v > 1)) throw new Error('Invalid profile evidence');
    ids.add(id);
  }
  return data;
}

export async function readProfile(path) {
  try {
    return validate(JSON.parse(await readFile(path, 'utf8')));
  } catch (error) {
    if (error.code === 'ENOENT') return { schema: 1, games: [] };
    throw error;
  }
}

// Lock before reading the latest snapshot. Interrupted writes leave the previous file intact.
export async function update(path, game) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const lock = await open(path + '.lock', 'wx', 0o600);
  const temp = path + '.' + randomUUID();
  try {
    if (game === null) {
      await unlink(path);
      return;
    }
    let data = await readProfile(path);
    if (typeof game === 'function') data = game(data);
    else {
      if (data.games.some(g => g.id === game.id)) return false;
      data.games.push(game);
    }
    const file = await open(temp, 'wx', 0o600);
    try {
      await file.writeFile(JSON.stringify(validate(data)));
      await file.sync();
    } finally { await file.close(); }
    await rename(temp, path);
    return true;
  } finally {
    await unlink(temp).catch(() => {});
    await lock.close();
    await unlink(path + '.lock');
  }
}

// One fractional observation per game per topic. Estimate risk of a flagged
// decision, not player strength. Beta(1,1) smoothing limits single-game impact.
export function estimate(games, topic) {
  const values = games.map(g => g.evidence[topic]).filter(v => v !== undefined);
  const a = 1 + values.reduce((s, v) => s + v, 0);
  const n = values.length + 2;
  const risk = a / n;
  const repeated = values.slice(-8).filter(v => v > 0).length >= 3;
  return { games: values.length, risk, spread: Math.sqrt(risk * (1 - risk) / (n + 1)),
    repeated, hint: repeated ? 'guided' : values.length >= 5 && risk < 0.2 ? 'independent' : 'prompt' };
}
