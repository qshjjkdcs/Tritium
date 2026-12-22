// Label self-play or external FEN datasets with UCI search cp (searchCp) for GPU training.
// Usage: node tools/fusion_label_search.mjs --dataset in.jsonl --out out.jsonl --limit 50 --depth 5 [--engine ./Tritium.exe] [--timeout-ms 60000]
// Resumable: skips rows already present in --out and appends each label incrementally.
import { readFileSync, appendFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { UciEngine } from './uci_match.mjs';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i >= 0 ? process.argv[i + 1] : d; };
const input = arg('dataset'), out = arg('out'), limit = Number(arg('limit', 50)), depth = Number(arg('depth', 5));
const timeoutMs = Number(arg('timeout-ms', 60000));
const enginePath = resolve(arg('engine', './Tritium.exe'));
if (!input || !out) throw new Error('need --dataset and --out');
const rows = readFileSync(input, 'utf8').split(/\r?\n/).filter(Boolean).slice(0, limit).map(l => JSON.parse(l));
const metaPath = arg('meta', '');
let whiteScore = null;
if (metaPath) {
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  const res = Array.isArray(meta) ? meta[0]?.result : meta.result;
  whiteScore = res === '1-0' ? 1 : res === '0-1' ? 0 : 0.5;
}
const evalFile = arg('eval-file', '');
const options = evalFile ? { EvalFile: resolve(evalFile) } : {};
const rowId = (r) => String(r.gameKey ?? r.key ?? r.fen) + ':' + String(r.ply ?? '');
const done = new Set();
if (existsSync(out)) {
  for (const line of readFileSync(out, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { done.add(rowId(JSON.parse(line))); } catch { /* ignore damaged trailing line */ }
  }
}
let engine = new UciEngine(enginePath, { options });
await engine.init();
let labeled = 0, failures = 0, already = 0;
for (const r of rows) {
  if (done.has(rowId(r))) { already++; continue; }
  try {
    await engine.newGame();
    engine.send('position fen ' + r.fen);
    engine.send('go depth ' + depth);
    let cp = null;
    await engine.waitFor(line => {
      const m = /score cp (-?\d+)/.exec(line);
      if (m) cp = Number(m[1]);
      return line.startsWith('bestmove');
    }, timeoutMs);
    if (cp !== null) {
      r.searchCp = cp;
      if (whiteScore !== null) r.target = r.side === 'w' ? whiteScore : 1 - whiteScore;
      appendFileSync(out, JSON.stringify(r) + '\n');
      done.add(rowId(r)); labeled++;
      if (labeled % 1000 === 0) console.log('labeled', labeled, 'of', rows.length);
    }
  } catch (e) {
    failures++;
    console.error('label failed', rowId(r), e.message);
    try { engine.child.kill(); } catch {}
    engine = new UciEngine(enginePath, { options });
    await engine.init();
  }
}
console.log('labeled', labeled, 'of', rows.length, 'already', already, 'failures', failures);
try { engine.quit(); } catch {}
process.exit(0);
