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

function boundaryMs(value) {
  if (value === null) return null;
  const m = typeof value === 'string' && value.match(/^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}:\d{2})(?:\.(\d{3}))?Z)?$/);
  if (!m) throw new Error('invalid date boundary');
  const iso = m[1] + 'T' + (m[2] || '00:00:00') + '.' + (m[3] || '000') + 'Z';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== iso)
    throw new Error('invalid date boundary');
  return ms;
}

export function convert(text, { side, player, fraction, testFrom = null, from = null, to = null,
    legacy = false, assumeNonOverlap = false } = {}) {
  const personal = player !== undefined;
  if (personal ? legacy !== false : (legacy !== true || !side || assumeNonOverlap))
    throw new Error('specify --player or explicitly request --legacy --side w|b');
  const fromMs = boundaryMs(from), toMs = boundaryMs(to);
  if ((!personal && (from !== null || to !== null))
      || (from !== null && to !== null && fromMs >= toMs))
    throw new Error('invalid date boundary');
  const cutoff = boundaryMs(testFrom);
  if (cutoff !== null && (!personal || fraction !== undefined))
    throw new Error('test cutoff requires player and excludes training fraction');
  if (fraction === undefined) fraction = 0.8;
  if (!(Number.isFinite(fraction) && fraction > 0 && fraction < 1)
      || (personal && (side !== undefined || !player.trim() || player.trim() === '?'))
      || (side !== undefined && !['w','b'].includes(side)))
    throw new Error('invalid player, side or training fraction');

  const raw = text.split(/\r?\n\s*\r?\n(?=\[)/).map(s => s.trim()).filter(Boolean);
  const games = [], seen = new Map(), sources = new Map();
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
    let end = null;
    if (personal) {
      // Only explicitly UTC completion tags can be compared to UTC starts.
      if (h.UTCEndDate !== undefined || h.UTCEndTime !== undefined) {
        end = utcTime({ UTCDate:h.UTCEndDate, UTCTime:h.UTCEndTime });
        if (end < time) throw new Error('completion before start');
      }
      if (fromMs !== null && time < fromMs) continue;
      if (toMs !== null && time >= toMs) continue;
      if (toMs !== null && end === null && assumeNonOverlap !== true)
        throw new Error('missing UTC completion for date window');
      if (toMs !== null && end !== null && end >= toMs)
        throw new Error('game overlaps date cutoff');
      const id = JSON.stringify([time, h.White, h.Black, moves]);
      if (h.GameId && h.GameId !== '?') {
        if (sources.has(h.GameId) && sources.get(h.GameId) !== id)
          throw new Error('conflicting source game ID');
        sources.set(h.GameId,id);
      }
      if (seen.has(id)) {
        if (seen.get(id) !== end) throw new Error('conflicting completion times');
        continue;
      }
      seen.set(id,end);
    }
    games.push({ id: 'g' + index, moves, color, time, end });
  }
  if (personal) games.sort((a,b) => a.time - b.time);
  let boundary = Math.max(1, Math.floor(games.length * fraction));
  if (cutoff !== null) boundary = games.findIndex(g => g.time >= cutoff);
  // Keep simultaneous games in the same fold.
  if (personal && boundary > 0 && boundary < games.length) {
    while (boundary && games[boundary - 1].time === games[boundary].time) boundary--;
  }
  if (boundary <= 0 || boundary >= games.length) throw new Error('need distinct train and test games');
  if (personal) {
    for (let i = 0; i < boundary; ++i) {
      if (games[i].end === null && assumeNonOverlap !== true)
        throw new Error('missing UTC completion; verify non-overlap before using --assume-non-overlap');
      if (games[i].end !== null && games[i].end >= (cutoff ?? games[boundary].time))
        throw new Error('training game overlaps test period');
    }
  }
  return games.map((g,i) => [i < boundary ? 'train' : 'test', g.id, g.color, ...g.moves].join(' ')).join('\n') + '\n';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, ...args] = process.argv.slice(2);
  try {
    const opts = {};
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--legacy') { opts.legacy = true; continue; }
      if (args[i] === '--assume-non-overlap') { opts.assumeNonOverlap = true; continue; }
      if (args[i+1] === undefined || args[i+1].startsWith('--')) throw new Error('missing argument');
      if (args[i] === '--side') opts.side = args[i+1];
      else if (args[i] === '--player') opts.player = args[i+1];
      else if (args[i] === '--train-frac') opts.fraction = Number(args[i+1]);
      else if (args[i] === '--test-from') opts.testFrom = args[i+1];
      else if (args[i] === '--from') opts.from = args[i+1];
      else if (args[i] === '--to') opts.to = args[i+1];
      else throw new Error('unknown argument');
      i++;
    }
    if (!file) throw new Error('expected PGN file [--legacy --side w|b | --player name [--assume-non-overlap]] [--train-frac fraction | --test-from UTC] [--from UTC] [--to UTC]');
    process.stdout.write(convert(readFileSync(file, 'utf8'), opts));
  } catch (err) {
    console.error(err.code ? 'Cannot read PGN' : err.message);
    process.exitCode = 1;
  }
}
