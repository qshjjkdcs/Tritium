// Training dataset v2. Split by complete move sequence before deduplication.
// Earlier splits own shared examples (train, validation, test).
// Usage: node tools/training_dataset.mjs <input.pgn> [--out records.jsonl]
//        [--val 0.1] [--test 0.1] [--disjoint-positions] [--seed 1]
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { Chess } from '../tools/node_modules/chess.js/dist/esm/chess.js';

export function canonicalKey(fen) {
  const f = fen.trim().split(/\s+/);
  return f.slice(0, 4).join(' ');
}

function splitPgn(text) {
  return text.split(/\r?\n\s*\r?\n(?=\[)/).map(s => s.trim()).filter(Boolean);
}

export function buildDataset(pgnText, { seed = 1, valFrac = 0.1, testFrac = 0.1, cacheDir = null, disjointPositions = false } = {}) {
  if (!Number.isSafeInteger(seed) || !Number.isFinite(valFrac) || !Number.isFinite(testFrac)
      || valFrac < 0 || testFrac < 0 || valFrac + testFrac > 1)
    throw new Error('invalid split parameters');
  if (typeof disjointPositions !== 'boolean') throw new Error('invalid disjointPositions');
  const schema = disjointPositions ? 'position-disjoint-v1' : 'game-sequence-v2';
  let cacheFile;
  if (cacheDir) {
    const id = createHash('sha256').update(JSON.stringify([schema, seed, valFrac, testFrac]))
      .update(pgnText).digest('hex');
    cacheFile = path.join(cacheDir, id + '.json');
    if (existsSync(cacheFile)) {
      try {
        const cached = JSON.parse(readFileSync(cacheFile, 'utf8'));
        if (cached.stats?.schema === schema && Number.isSafeInteger(cached.stats.excludedRows) && Array.isArray(cached.records)
            && cached.records.length === cached.stats.records) return cached;
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
      }
    }
  }

  const raw = splitPgn(pgnText);
  const buckets = { train: [], val: [], test: [] };
  const stats = { schema, inputGames: raw.length, skippedVariant: 0, invalidGames: 0, keptGames: 0,
    duplicates: 0, records: 0, train: 0, val: 0, test: 0, uniqueKeys: 0,
    crossSplitDuplicates: 0, sharedPositionKeys: 0, excludedRows: 0 };
  raw.forEach((pgn, gi) => {
    if (/\[Variant "(?!Standard)/i.test(pgn) || /\[FEN "/i.test(pgn)) {
      stats.skippedVariant++;
      return;
    }
    const chess = new Chess();
    try { chess.loadPgn(pgn); } catch { stats.invalidGames++; return; }
    const hist = chess.history({ verbose: true });
    if (hist.length < 2) { stats.invalidGames++; return; }
    // Index, PGN headers, comments and formatting must not affect membership.
    const sequence = hist.map(m => m.lan).join(' ');
    const gameKey = createHash('sha256').update(sequence).digest('hex');
    const u = createHash('sha256').update(seed + ':' + gameKey).digest().readUInt32BE() / 2 ** 32;
    const split = u < testFrac ? 'test' : u < testFrac + valFrac ? 'val' : 'train';
    const visits = new Map();
    for (const [ply, m] of hist.entries()) {
      // chess.js already supplies the pre-move FEN. Avoid a second SAN replay.
      const fen = m.before;
      const key = canonicalKey(fen);
      const repetition = (visits.get(key) || 0) + 1;
      visits.set(key, repetition);
      buckets[split].push({ game: gi, gameKey, ply, split, key, fen, repetition, uci: m.lan, side: m.color });
    }
    stats.keptGames++;
  });

  const records = [], seen = new Map(), keys = new Map(), shared = new Set();
  for (const split of ['train', 'val', 'test']) {
    for (const row of buckets[split]) {
      // Earlier splits own all replies. Test games cannot alter training.
      if (!keys.has(row.key)) keys.set(row.key, split);
      else if (keys.get(row.key) !== split) {
        shared.add(row.key);
        if (disjointPositions) {
          stats.excludedRows++;
          continue;
        }
      }
      // Keep the halfmove clock and current occurrence, omit only fullmove number.
      const id = row.fen.slice(0, row.fen.lastIndexOf(' ')) + '|' + row.repetition + '|' + row.uci;
      if (seen.has(id)) {
        stats.duplicates++;
        if (seen.get(id) !== split) stats.crossSplitDuplicates++;
        continue;
      }
      seen.set(id, split);
      records.push(row);
      stats[split]++;
    }
  }
  stats.records = records.length;
  stats.uniqueKeys = keys.size;
  stats.sharedPositionKeys = shared.size;
  const result = { records, stats };
  if (cacheFile) {
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(cacheFile, JSON.stringify(result), { mode: 0o600 });
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const input = args[0];
  if (!input) { console.error('usage: training_dataset.mjs <pgn> [--disjoint-positions] [--out jsonl] [--val 0.1] [--test 0.1] [--seed 1] [--cache dir]'); process.exit(2); }
  let out = null, val = 0.1, test = 0.1, seed = 1, cacheDir = null, disjointPositions = false;
  for (let i = 1; i < args.length; i++) {
    if (args[i] !== '--disjoint-positions' && (!args[i+1] || args[i+1].startsWith('--')))
      throw new Error('missing dataset option value');
    if (args[i] === '--out') out = args[++i];
    else if (args[i] === '--val') val = Number(args[++i]);
    else if (args[i] === '--test') test = Number(args[++i]);
    else if (args[i] === '--seed') seed = Number(args[++i]);
    else if (args[i] === '--cache') cacheDir = args[++i];
    else if (args[i] === '--disjoint-positions') disjointPositions = true;
    else throw new Error('unknown dataset option');
  }
  const { records, stats } = buildDataset(readFileSync(input, 'utf8'), { seed, valFrac: val, testFrac: test, cacheDir, disjointPositions });
  if (out) writeFileSync(out, records.map(r => JSON.stringify(r)).join('\n') + '\n');
  console.log(JSON.stringify(stats));
}
