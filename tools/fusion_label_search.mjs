// Label self-play dataset fens with UCI search cp (searchCp) for GPU training.
// Usage: node tools/fusion_label_search.mjs --dataset in.jsonl --out out.jsonl --limit 50 --depth 5 [--engine ./Tritium.exe]
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { UciEngine } from './uci_match.mjs';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i >= 0 ? process.argv[i + 1] : d; };
const input = arg('dataset'), out = arg('out'), limit = Number(arg('limit', 50)), depth = Number(arg('depth', 5));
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
const engine = new UciEngine(enginePath, { options: evalFile ? { EvalFile: resolve(evalFile) } : {} });
await engine.init();
let labeled = 0;
const lines = [];
for (const r of rows) {
  await engine.newGame();
  engine.send('position fen ' + r.fen);
  engine.send('go depth ' + depth);
  let cp = null;
  await engine.waitFor(line => {
    const m = /score cp (-?\d+)/.exec(line);
    if (m) cp = Number(m[1]);
    return line.startsWith('bestmove');
  }, 60);
  if (cp !== null) {
    r.searchCp = cp;
    if (whiteScore !== null) r.target = r.side === 'w' ? whiteScore : 1 - whiteScore;
    lines.push(JSON.stringify(r)); labeled++;
  }
}
writeFileSync(out, lines.join('\n') + '\n');
console.log('labeled', labeled, 'of', rows.length);
process.exit(0);
