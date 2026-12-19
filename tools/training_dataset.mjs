// Tritium training dataset builder Ã¢â‚¬â€ intelligent dataset filtering
// (Training Acceleration Prompt Ã‚Â§2.6).
//
// - canonical position keys (board, side, castling, en passant)
// - skips invalid games, non-Standard variants and FEN setups
// - deduplicates records by (canonical position, played move)
// - deterministic GAME-LEVEL train/val/test split (no related-position leakage)
// - provenance summary (counts, split sizes, unique keys)
//
// Usage: node tools/training_dataset.mjs <input.pgn> [--out records.jsonl]
//        [--val 0.1] [--test 0.1] [--seed 1]
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Chess } from '../tools/node_modules/chess.js/dist/esm/chess.js';

export function canonicalKey(fen) {
  const f = fen.trim().split(/\s+/);
  return f.slice(0, 4).join(' ');
}

function splitPgn(text) {
  return text.split(/\r?\n\s*\r?\n(?=\[)/).map(s => s.trim()).filter(Boolean);
}

export function buildDataset(pgnText, { seed = 1, valFrac = 0.1, testFrac = 0.1, cacheDir = null } = {}) {
  let cacheFile = null;
  if (cacheDir) {
    cacheFile = path.join(cacheDir, createHash('sha1').update(pgnText + '|' + seed + '|' + valFrac + '|' + testFrac).digest('hex') + '.json');
    if (existsSync(cacheFile)) return JSON.parse(readFileSync(cacheFile, 'utf8'));
  }
  const raw = splitPgn(pgnText);
  const records = [];
  const seen = new Set();
  const keys = new Set();
  const stats = { inputGames: raw.length, skippedVariant: 0, invalidGames: 0, keptGames: 0,
                  duplicates: 0, records: 0, train: 0, val: 0, test: 0, uniqueKeys: 0 };
  raw.forEach((pgn, gi) => {
    if (/\[Variant "(?!Standard)/i.test(pgn) || /\[FEN "/.test(pgn)) { stats.skippedVariant++; return; }
    let chess;
    try { chess = new Chess(); chess.loadPgn(pgn); } catch { stats.invalidGames++; return; }
    const hist = chess.history({ verbose: true });
    if (hist.length < 2) { stats.invalidGames++; return; }
    const h = createHash('sha1').update(seed + ':' + gi + ':' + pgn.slice(0, 200)).digest('hex');
    const u = parseInt(h.slice(0, 8), 16) / 0xffffffff;
    const split = u < testFrac ? 'test' : u < testFrac + valFrac ? 'val' : 'train';
    const c2 = new Chess();
    for (let ply = 0; ply < hist.length; ply++) {
      const m = hist[ply];
      const fen = c2.fen();
      const key = canonicalKey(fen);
      const uci = m.lan || (m.from + m.to + (m.promotion || ''));
      const dedupe = key + '|' + uci;
      if (seen.has(dedupe)) { stats.duplicates++; }
      else {
        seen.add(dedupe); keys.add(key);
        records.push({ game: gi, ply, split, key, fen, uci, side: c2.turn() });
        stats[split]++;
      }
      try { c2.move(m.san); } catch { break; }
    }
    stats.keptGames++;
  });
  stats.records = records.length;
  stats.uniqueKeys = keys.size;
  const result = { records, stats };
  if (cacheFile) { mkdirSync(cacheDir, { recursive: true }); writeFileSync(cacheFile, JSON.stringify(result)); }
  return result;
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('training_dataset.mjs')) {
  const args = process.argv.slice(2);
  const input = args[0];
  if (!input) { console.error('usage: training_dataset.mjs <pgn> [--out jsonl] [--val 0.1] [--test 0.1] [--seed 1] [--cache dir]'); process.exit(2); }
  let out = null, val = 0.1, test = 0.1, seed = 1, cacheDir = null;
  for (let i = 1; i < args.length; i++) {
    if (args[i] === '--out') out = args[++i];
    else if (args[i] === '--val') val = Number(args[++i]);
    else if (args[i] === '--test') test = Number(args[++i]);
    else if (args[i] === '--seed') seed = Number(args[++i]);
    else if (args[i] === '--cache') cacheDir = args[++i];
  }
  const { records, stats } = buildDataset(readFileSync(input, 'utf8'), { seed, valFrac: val, testFrac: test, cacheDir });
  if (out) writeFileSync(out, records.map(r => JSON.stringify(r)).join('\n') + '\n');
  console.log(JSON.stringify(stats));
}
