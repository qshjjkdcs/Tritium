// Label standard chess positions with completed, side-to-move UCI scores.
// A resumable output belongs to one exact batch and teacher configuration.
import { createHash } from 'node:crypto';
import { readFileSync, appendFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Chess } from 'chess.js';
import { UciEngine } from './uci_match.mjs';

const arg = (name, fallback) => {
  const index = process.argv.indexOf('--' + name);
  return index < 0 ? fallback : process.argv[index + 1];
};
const sha256 = data => createHash('sha256').update(data).digest('hex');
const rowId = row => JSON.stringify([row.gameKey ?? row.key ?? row.fen, row.ply ?? null, row.fen]);

function parsePosition(row) {
  if (typeof row.fen !== 'string' || /[\r\n\0]/.test(row.fen)) throw new Error('invalid FEN');
  const board = new Chess(row.fen);
  if (row.side !== undefined && row.side !== board.turn()) throw new Error('FEN side mismatch');
  return board;
}

export async function search(engine, board, fen, depth, timeoutMs) {
  await engine.newGame();
  engine.send('position fen ' + fen);
  engine.send('go depth ' + depth);
  let finalScore;
  let error;
  const best = await engine.waitFor(line => {
    if (/^info string invalid (fen|depth|search limit)\b/i.test(line)) error = line;
    if (/^info depth \d+\b/.test(line)) {
      const score = /^info depth (\d+) multipv 1 score (cp|mate) (-?\d+)(?: |$)/.exec(line);
      finalScore = score && !/\b(?:lowerbound|upperbound)\b/.test(line)
        ? { depth: Number(score[1]), kind: score[2], value: Number(score[3]) }
        : null;
    }
    return /^bestmove\s/.test(line);
  }, timeoutMs);
  if (error) throw new Error(error);
  const move = best.split(/\s+/)[1];
  if (!board.moves({ verbose: true }).some(candidate => candidate.lan === move))
    throw new Error('illegal bestmove ' + move);
  if (!finalScore || finalScore.depth !== depth || !Number.isSafeInteger(finalScore.value))
    throw new Error('missing exact score at requested depth ' + depth);
  return finalScore.kind === 'mate' ? null : finalScore.value;
}

async function run() {
  const input = arg('dataset'), out = arg('out');
  const limit = Number(arg('limit', 50)), depth = Number(arg('depth', 5));
  const timeoutMs = Number(arg('timeout-ms', 60000));
  if (!input || !out || resolve(input) === resolve(out)) throw new Error('need distinct --dataset and --out');
  if (![limit, depth, timeoutMs].every(n => Number.isSafeInteger(n) && n > 0))
    throw new Error('invalid label limits');
  const enginePath = resolve(arg('engine', './Tritium.exe'));
  const evalFile = arg('eval-file', '');
  const options = evalFile ? { EvalFile: resolve(evalFile) } : {};
  const rows = readFileSync(input, 'utf8').split(/\r?\n/).filter(Boolean).slice(0, limit).map(JSON.parse);
  const metaPath = arg('meta', '');
  let whiteScore = null;
  if (metaPath) {
    const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
    const result = Array.isArray(meta) ? meta[0]?.result : meta.result;
    if (!['1-0', '0-1', '1/2-1/2'].includes(result)) throw new Error('invalid game result');
    whiteScore = result === '1-0' ? 1 : result === '0-1' ? 0 : 0.5;
  }
  const labelEngineSha256 = sha256(readFileSync(enginePath));
  const labelNetSha256 = evalFile ? sha256(readFileSync(options.EvalFile)) : null;
  const labelBatch = sha256(JSON.stringify({ schema: 2, rows, depth, whiteScore, labelEngineSha256, labelNetSha256 }));
  const inputs = new Set(rows.map(rowId));
  const done = new Set();
  if (existsSync(out)) {
    const text = readFileSync(out, 'utf8');
    if (text && !text.endsWith('\n')) throw new Error('truncated label output');
    for (const line of text.split(/\r?\n/).filter(Boolean)) {
      const saved = JSON.parse(line);
      const id = rowId(saved);
      if (saved.labelBatch !== labelBatch || saved.labelDepth !== depth ||
          saved.labelNetSha256 !== labelNetSha256 || saved.labelEngineSha256 !== labelEngineSha256 ||
          !Number.isSafeInteger(saved.searchCp) || !inputs.has(id) || done.has(id))
        throw new Error('incompatible label output, use a fresh --out');
      done.add(id);
    }
  }
  // Keep standalone labels on the same settings as Fusion worker jobs.
  // Batch v2 keeps earlier desktop-influenced outputs out of resumed runs.
  const engine = new UciEngine(enginePath, {
    options, env: { ...process.env, TRITIUM_FUSION_WORKER: '1' }
  });
  let loaded = false;
  let labeled = 0, skipped = 0, already = 0;
  try {
    await engine.init(line => {
      if (line === 'info string EvalFile loaded ' + options.EvalFile) loaded = true;
    });
    if (evalFile && !loaded) throw new Error('engine did not confirm requested EvalFile');
    for (const row of rows) {
      const id = rowId(row);
      if (done.has(id)) { already++; continue; }
      const board = parsePosition(row);
      if (board.isCheckmate() || board.isStalemate()) { skipped++; continue; }
      const searchCp = await search(engine, board, row.fen, depth, timeoutMs);
      if (searchCp === null) { skipped++; continue; }
      const result = { ...row, searchCp, labelDepth: depth, labelEngineSha256, labelNetSha256, labelBatch };
      if (whiteScore !== null) result.target = board.turn() === 'w' ? whiteScore : 1 - whiteScore;
      appendFileSync(out, JSON.stringify(result) + '\n');
      done.add(id);
      labeled++;
      if (labeled % 1000 === 0) console.log('labeled', labeled, 'of', rows.length);
    }
    if (sha256(readFileSync(enginePath)) !== labelEngineSha256 ||
        (evalFile && sha256(readFileSync(options.EvalFile)) !== labelNetSha256))
      throw new Error('teacher changed while labeling');
    console.log('labeled', labeled, 'of', rows.length, 'already', already, 'skipped terminal or mate', skipped);
  } finally {
    engine.quit();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch(error => {
    console.error('label failed:', error.message);
    process.exitCode = 1;
  });
}
