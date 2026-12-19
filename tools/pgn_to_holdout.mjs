// Local replay only. Output rows still contain private game histories.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Chess } from 'chess.js';

function utcTime(headers) {
  const { UTCDate, UTCTime } = headers;
  if (!/^\d{4}\.\d{2}\.\d{2}$/.test(UTCDate) || !/^\d{2}:\d{2}:\d{2}$/.test(UTCTime))
    throw new Error('missing UTC game timestamp');
  const iso = UTCDate.replaceAll('.', '-') + 'T' + UTCTime + '.000Z';
  const time = Date.parse(iso);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== iso)
    throw new Error('invalid UTC game timestamp');
  return time;
}

export function convert(text, { side, player, fraction = 0.8, from = null, to = null } = {}) {
  const personal = player !== undefined;
  const fromMs = from == null ? null : Date.parse(from);
  const toMs = to == null ? null : Date.parse(to);
  if ((fromMs !== null && !Number.isFinite(fromMs)) || (toMs !== null && !Number.isFinite(toMs)))
    throw new Error('invalid date boundary');
  if (!(Number.isFinite(fraction) && fraction > 0 && fraction < 1)
      || (personal && (side !== undefined || !player.trim() || player.trim() === '?'))
      || (side !== undefined && !['w','b'].includes(side)))
    throw new Error('invalid player, side or training fraction');

  const raw = text.split(/\r?\n\s*\r?\n(?=\[)/).map(s => s.trim()).filter(Boolean);
  const games = [], seen = new Set();
  for (const [index, pgn] of raw.entries()) {
    const chess = new Chess();
    try { chess.loadPgn(pgn); } catch { continue; }
    const h = chess.getHeaders();
    if (h.FEN || (h.Variant && h.Variant !== 'Standard')) continue;
    let color = side ?? 'w';
    if (personal) {
      const white = h.White === player, black = h.Black === player;
      if (!white && !black) continue;
      if (white && black) throw new Error('ambiguous player colour');
      color = white ? 'w' : 'b';
    }
    const moves = chess.history({ verbose: true }).map(m => m.lan);
    if (moves.length < 4) continue;
    const time = personal ? utcTime(h) : null;
    if (personal) {
      if (fromMs !== null && time < fromMs) continue;
      if (toMs !== null && time >= toMs) continue;
      const id = JSON.stringify([time, h.White, h.Black, moves]);
      if (seen.has(id)) continue;
      seen.add(id);
    }
    games.push({ id: 'g' + index, moves, color, time });
  }
  if (personal) games.sort((a,b) => a.time - b.time);
  let boundary = Math.max(1, Math.floor(games.length * fraction));
  // Keep simultaneous games in the same fold.
  if (personal && boundary < games.length) {
    while (boundary && games[boundary - 1].time === games[boundary].time) boundary--;
  }
  if (!boundary || boundary >= games.length) throw new Error('need distinct train and test games');
  return games.map((g,i) => [i < boundary ? 'train' : 'test', g.id, g.color, ...g.moves].join(' ')).join('\n') + '\n';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, ...args] = process.argv.slice(2);
  try {
    const opts = {};
    for (let i = 0; i < args.length; i += 2) {
      if (args[i+1] === undefined) throw new Error('missing argument');
      if (args[i] === '--side') opts.side = args[i+1];
      else if (args[i] === '--player') opts.player = args[i+1];
      else if (args[i] === '--train-frac') opts.fraction = Number(args[i+1]);
      else if (args[i] === '--from') opts.from = args[i+1];
      else if (args[i] === '--to') opts.to = args[i+1];
      else throw new Error('unknown argument');
    }
    if (!file) throw new Error('expected PGN file [--side w|b | --player name] [--train-frac fraction]');
    process.stdout.write(convert(readFileSync(file, 'utf8'), opts));
  } catch (err) {
    console.error(err.code ? 'Cannot read PGN' : err.message);
    process.exitCode = 1;
  }
}
