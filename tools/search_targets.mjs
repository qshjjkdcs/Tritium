// Search-score targets for NNUE distillation: for each training row, run the
// engine at a fixed depth and record the final score (cp, side-to-move POV).
// Output JSONL = input rows + searchCp (+ searchDepth, searchMate flag).
// Usage: node tools/search_targets.mjs --data training.jsonl --out search_targets.jsonl
//        [--engine ./Tritium.exe] [--depth 5] [--limit 3000] [--stride 1]
import { readFileSync, writeFileSync } from 'node:fs';
import { UciEngine } from './uci_match.mjs';

function parseArgs(argv) {
  const a = { engine: './Tritium.exe', depth: 5, limit: 0, stride: 1, data: null, out: null };
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i], v = argv[i + 1];
    if (k === '--engine') a.engine = v;
    else if (k === '--depth') a.depth = Number(v);
    else if (k === '--limit') a.limit = Number(v);
    else if (k === '--stride') a.stride = Number(v);
    else if (k === '--data') a.data = v;
    else if (k === '--out') a.out = v;
    else throw new Error('unknown argument: ' + k);
  }
  return a;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (!a.data || !a.out) throw new Error('--data and --out required');
  let rows = readFileSync(a.data, 'utf8').split('\n').filter(Boolean).map(JSON.parse);
  rows = rows.filter((_, i) => i % a.stride === 0);
  if (a.limit) rows = rows.slice(0, a.limit);
  const engine = new UciEngine(a.engine);
  let last = null;
  const orig = engine._line.bind(engine);
  engine._line = (line) => {
    const m = / score (cp|mate) (-?\d+)/.exec(line);
    if (m) last = { kind: m[1], v: Number(m[2]) };
    orig(line);
  };
  await engine.init();
  await engine.newGame();
  const out = [];
  let skipped = 0;
  let t0 = Date.now();
  try {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      last = null;
      engine.send('position fen ' + r.fen);
      engine.send('go depth ' + a.depth);
      await engine.waitFor(l => l.startsWith('bestmove'), 60000);
      if (!last || last.kind !== 'cp') { skipped++; continue; }
      out.push({ ...r, searchCp: last.v, searchDepth: a.depth });
      if ((i + 1) % 500 === 0) console.error('progress', i + 1, '/', rows.length, ((Date.now() - t0) / 1000).toFixed(1) + 's');
    }
  } finally { engine.quit(); }
  writeFileSync(a.out, out.map(r => JSON.stringify(r)).join('\n') + '\n');
  console.log(JSON.stringify({ rows: rows.length, kept: out.length, skipped, depth: a.depth, seconds: (Date.now() - t0) / 1000 }));
}

main().catch(e => { console.error(e.message); process.exitCode = 1; });
