// PGN import -> real human-game rows, plus deterministic provenance-aware splitting.
// No network access here: pass PGN text/files already on disk (see --fetch-lichess).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';
import { extractRowsFromGame } from './deuterium_features.mjs';
import { CATEGORIES } from './deuterium_schema.mjs';
import { deterministicShuffle, hashString, sha256Hex } from './deuterium_util.mjs';

const RESULTS = new Set(['1-0', '0-1', '1/2-1/2', '*']);

function clockFromComments(comments) {
  for (const comment of comments) {
    const m = /\[%clk\s+(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)\]/.exec(comment);
    if (m) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  }
  return null;
}

// Tokenize PGN movetext: strips move numbers, skips comments/variations/NAGs, keeps SAN
// tokens and their brace comments (for [%clk ...]).
export function parseMovetext(text) {
  const moves = [];
  let pendingComments = [];
  let result = null;
  let i = 0;
  const len = text.length;
  while (i < len) {
    const c = text[i];
    if (c === '{') {
      const end = text.indexOf('}', i + 1);
      const comment = text.slice(i + 1, end < 0 ? len : end);
      const last = moves[moves.length - 1];
      if (last) last.comments.push(comment);
      else pendingComments.push(comment);
      i = end < 0 ? len : end + 1;
    } else if (c === ';') {
      while (i < len && text[i] !== '\n') i++;
    } else if (c === '(') {
      let depth = 1;
      i++;
      while (i < len && depth > 0) {
        if (text[i] === '{') {
          const end = text.indexOf('}', i + 1);
          i = end < 0 ? len : end + 1;
        } else {
          if (text[i] === '(') depth++;
          else if (text[i] === ')') depth--;
          i++;
        }
      }
    } else if (c === '$') {
      i++;
      while (i < len && /[0-9]/.test(text[i])) i++;
    } else if (/\s/.test(c)) {
      i++;
    } else if (c === '}' || c === ')') {
      i++; // stray delimiter
    } else {
      let j = i;
      while (j < len && !/[\s{}();$]/.test(text[j])) j++;
      let token = text.slice(i, j);
      i = j;
      if (RESULTS.has(token)) { result = token; break; }
      token = token.replace(/^\d+\.+/, ''); // "1.e4", "12...Nf6", "3."
      if (!token || /^\.+$/.test(token)) continue;
      const move = { san: token, comments: pendingComments, clockSeconds: null };
      pendingComments = [];
      moves.push(move);
    }
  }
  for (const move of moves) move.clockSeconds = clockFromComments(move.comments);
  return { moves, result };
}

// Parse all games from a PGN string. Returns { index, headers, moves, result }.
export function parsePgnGames(pgnText) {
  const lines = String(pgnText).replace(/^\uFEFF/, '').split(/\r?\n/);
  const games = [];
  let headers = null;
  let movetext = '';
  let inHeaderBlock = false;

  const finish = () => {
    if (headers !== null || movetext.trim() !== '') {
      const parsed = parseMovetext(movetext);
      games.push({
        index: games.length,
        headers: headers || {},
        moves: parsed.moves,
        result: parsed.result || headers?.Result || null,
      });
    }
    headers = null;
    movetext = '';
    inHeaderBlock = false;
  };

  const headerRe = /\[([A-Za-z0-9_]+)\s+"((?:[^"\\]|\\.)*)"\]/g;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('[')) {
      if (inHeaderBlock && movetext.trim() !== '') finish(); // next game's header block
      if (!inHeaderBlock) { headers = {}; inHeaderBlock = true; }
      headerRe.lastIndex = 0;
      let m;
      while ((m = headerRe.exec(trimmed))) {
        headers[m[1]] = m[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
      }
    } else if (trimmed !== '') {
      movetext += line + '\n';
    }
  }
  finish();
  return games;
}

function isStandardGame(game) {
  const variant = (game.headers.Variant || '').trim().toLowerCase();
  const variantOk = variant === '' || variant === 'standard' || variant === 'chess';
  const setupOk = !game.headers.FEN;
  return variantOk && setupOk;
}

function siteHost(site) {
  if (typeof site !== 'string' || !site) return 'unknown';
  try { return new URL(site).hostname; } catch { return 'unknown'; }
}

// Import real PGNs. `sources` is [{ name, text, path? }]. Every accepted game gets a
// unique group id; rows are HEURISTIC-labelled (see deuterium_features.mjs).
export function buildRealRowsFromPgns(sources, options = {}) {
  const files = [];
  const rows = [];
  const usedKeys = new Set();
  const siteHosts = {};
  let gamesTotal = 0, gamesUsed = 0, skippedVariant = 0, skippedSetup = 0;
  let illegalMoveGames = 0, illegalMoves = 0, emptyGames = 0;
  const warnings = [];

  for (const source of sources) {
    const name = source.name || (source.path ? basename(source.path) : 'input.pgn');
    const text = source.text;
    const sha256 = sha256Hex(text);
    const games = parsePgnGames(text);
    gamesTotal += games.length;
    let fileGamesUsed = 0;
    let fileRows = 0;
    for (const game of games) {
      const variant = (game.headers.Variant || '').trim();
      if (variant && !['standard', 'chess'].includes(variant.toLowerCase())) { skippedVariant++; continue; }
      if (game.headers.FEN) { skippedSetup++; continue; }
      if (!isStandardGame(game) || !Array.isArray(game.moves) || game.moves.length === 0) { emptyGames++; continue; }
      let baseKey = game.headers.GameId || game.headers.Site ||
        [game.headers.Date || 'nodate', game.headers.White || 'white', game.headers.Black || 'black', game.headers.Round || '?'].join('|');
      if (baseKey.length > 100) baseKey = sha256Hex(baseKey).slice(0, 16);
      let key = baseKey;
      let suffix = 2;
      while (usedKeys.has(key)) key = `${baseKey}#${suffix++}`;
      usedKeys.add(key);
      const extracted = extractRowsFromGame(game, { gameId: key, sourceFile: name });
      if (extracted.rows.length === 0) { emptyGames++; continue; }
      if (extracted.warnings.length > 0) {
        illegalMoveGames++;
        illegalMoves += extracted.warnings.length;
        if (warnings.length < 20) warnings.push(`${name}: ${game.headers.GameId || key}: ${extracted.warnings[0]}`);
      }
      for (const row of extracted.rows) {
        row.meta.site = game.headers.Site || null;
        rows.push(row);
      }
      fileGamesUsed++;
      fileRows += extracted.rows.length;
      gamesUsed++;
      const host = siteHost(game.headers.Site);
      siteHosts[host] = (siteHosts[host] || 0) + 1;
    }
    files.push({
      file: name, sha256, gamesInFile: games.length, usableGames: fileGamesUsed, rows: fileRows,
    });
  }

  const labelCounts = countLabels(rows);
  return {
    rows, files,
    summary: {
      files: files.length, gamesTotal, gamesUsed, skippedVariant, skippedSetup, emptyGames,
      illegalMoveGames, illegalMoves, rows: rows.length, siteHosts, labelCounts,
    },
    warnings,
  };
}

export function countLabels(rows) {
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
  for (const row of rows) counts[CATEGORIES[row.label]]++;
  return counts;
}

// Deterministically split rows into train/validation BY GROUP (whole games stay on one
// side). Throws if fewer than two groups exist: no silent leakage / no fake holdout.
export function splitRowsByGroup(rows, { valFraction = 0.2, seed = 20261221 } = {}) {
  const keys = [...new Set(rows.map((row) => row.groupId ?? row.gameId))].sort();
  const n = keys.length;
  if (n < 2) throw new Error(`need at least two groups for a group-aware train/validation split (got ${n})`);
  const order = deterministicShuffle(keys, seed);
  let valGroups = Math.max(1, Math.floor(n * valFraction));
  if (valGroups > n - 1) valGroups = n - 1;
  const valKeys = new Set(order.slice(0, valGroups));
  const trainKeys = new Set(order.slice(valGroups));
  const out = rows.map((row) => {
    const key = row.groupId ?? row.gameId;
    return { ...row, split: valKeys.has(key) ? 'validation' : 'train' };
  });
  const summary = {
    method: 'grouped-by-game',
    seed,
    valFraction,
    groups: n,
    trainGroups: trainKeys.size,
    valGroups: valKeys.size,
    trainRows: out.filter((r) => r.split === 'train').length,
    valRows: out.filter((r) => r.split === 'validation').length,
    valGroupKeys: order.slice(0, valGroups).sort(),
    trainGroupKeys: order.slice(valGroups).sort(),
    labelCounts: {
      train: countLabels(out.filter((r) => r.split === 'train')),
      validation: countLabels(out.filter((r) => r.split === 'validation')),
    },
  };
  return { rows: out, summary };
}

// Top-level *.pgn files in a directory, sorted by name (no recursion; deterministic).
export function listPgnFiles(dir) {
  const st = statSync(dir);
  if (!st.isDirectory()) throw new Error(`not a directory: ${dir}`);
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.pgn$/i.test(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, 'en'))
    .map((name) => join(dir, name));
}

export function readPgnSources(paths) {
  return paths.map((p) => ({ name: basename(p), text: readFileSync(p, 'utf8') }));
}

export { hashString };
