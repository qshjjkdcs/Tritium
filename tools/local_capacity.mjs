// Local synthetic fixed-depth CPU workload. No labels, game files or network.
import { Chess } from 'chess.js';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { UciEngine } from './uci_match.mjs';
import { teacherCandidates } from './synthetic_positions.mjs';

const depth = 7;
export async function search(engine, fen) {
  const board = new Chess(fen);
  await engine.newGame();
  engine.send('position fen ' + board.fen());
  engine.send('go depth ' + depth);
  let reported;
  const line = await engine.waitFor(s => {
    if (s.startsWith('info depth ' + depth + ' ')) {
      const m = s.match(/\bnodes (\d+)\b/);
      if (m) reported = Number(m[1]);
    }
    return /^bestmove\s/.test(s);
  });
  if (!Number.isSafeInteger(reported) || reported < 1)
    throw new Error('missing final depth node count');
  const move = line.split(/\s+/)[1];
  if (!board.moves({verbose:true}).some(m => m.lan === move))
    throw new Error('illegal teacher move');
  return reported;
}

export function latency(samples) {
  if (!samples.length || samples.some(x => !Number.isFinite(x) || x < 0))
    throw new Error('invalid latency samples');
  const sorted = [...samples].sort((a,b) => a-b);
  const n = sorted.length;
  return { meanMs: sorted.reduce((a,b) => a+b,0)/n,
    medianMs: (sorted[Math.floor((n-1)/2)] + sorted[Math.floor(n/2)])/2,
    p95Ms: sorted[Math.ceil(0.95*n)-1] };
}

async function run(engine, opening) {
  const start = performance.now();
  const {manifest, candidates} = teacherCandidates(6, {
    seed:7, maxPlies:16, samplerSeed:2, reservedFens:[new Chess().fen()], rates:{opening}
  });
  const prepared = performance.now();
  let reportedNodes = 0;
  const times = [];
  for (const {fen} of candidates) {
    const before = performance.now();
    reportedNodes += await search(engine,fen);
    times.push(performance.now()-before);
  }
  const elapsedMs = performance.now()-start;
  return {manifest, preparationMs:prepared-start, elapsedMs, reportedNodes,
    positionsPerSecond:1000*candidates.length/elapsedMs, ...latency(times)};
}

async function main() {
  const file = realpathSync(process.argv[2]);
  const engineSha256 = createHash('sha256').update(readFileSync(file)).digest('hex');
  const engine = new UciEngine(file);
  try {
    await engine.init();
    engine.send('setoption name Threads value 1');
    engine.send('setoption name Hash value 16');
    await search(engine,new Chess().fen());
    const runs = [];
    for (const rate of [1,0.5,0.5,1]) runs.push(await run(engine,rate));
    console.log(JSON.stringify({engineSha256,node:process.version,depth,
      requestedThreads:1,requestedHashMiB:16,runs}));
  } finally { engine.quit(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch(e => { console.error(e.message); process.exitCode = 1; });
