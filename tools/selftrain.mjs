// Self-training cycle orchestrator (stage 1): self-play -> dataset.
// Usage: node tools/selftrain.mjs cycle --engine ./Tritium.exe --version v0001
//          --dir runs/v0001 --games 4 --movetime 50 --max-plies 200 --seed 1
// Later stages (trainer, evaluation gate, promote/rollback) plug in after the
// dataset is written.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { selfPlayGame } from './selfplay.mjs';
import { buildDataset } from './training_dataset.mjs';

export async function runCycle({ engine = './Tritium.exe', version = 'v0', dir, games = 1, movetime = 50, maxPlies = 200, seed = 1 } = {}) {
  if (!dir) throw new Error('dir required');
  mkdirSync(dir, { recursive: true });
  const pgns = [], metas = [];
  for (let i = 0; i < games; i++) {
    const g = await selfPlayGame(engine, { opening: 'startpos', movetime, maxPlies, versionId: version, gameId: i });
    pgns.push(g.pgn);
    metas.push({ gameId: i, result: g.result, reason: g.reason, plies: g.plies });
  }
  const text = pgns.join('\n\n') + '\n';
  const pgnPath = join(dir, 'selfplay.pgn');
  writeFileSync(pgnPath, text);
  const { records, stats } = buildDataset(text, { seed });
  writeFileSync(join(dir, 'dataset.jsonl'), records.map(r => JSON.stringify(r)).join('\n') + '\n');
  writeFileSync(join(dir, 'dataset.stats.json'), JSON.stringify(stats, null, 1));
  writeFileSync(join(dir, 'selfplay.meta.json'), JSON.stringify(metas, null, 1));
  return { pgnPath, stats, games: metas };
}

function parseArgs(argv) {
  const a = { cmd: argv[0], engine: './Tritium.exe', version: 'v0', dir: null, games: 1, movetime: 50, maxPlies: 200, seed: 1 };
  for (let i = 1; i < argv.length; i += 2) {
    const k = argv[i];
    if (argv[i + 1] === undefined) throw new Error('missing value for ' + k);
    if (k === '--engine') a.engine = argv[i + 1];
    else if (k === '--version') a.version = argv[i + 1];
    else if (k === '--dir') a.dir = argv[i + 1];
    else if (k === '--games') a.games = Number(argv[i + 1]);
    else if (k === '--movetime') a.movetime = Number(argv[i + 1]);
    else if (k === '--max-plies') a.maxPlies = Number(argv[i + 1]);
    else if (k === '--seed') a.seed = Number(argv[i + 1]);
    else throw new Error('unknown argument: ' + k);
  }
  return a;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (a.cmd !== 'cycle') throw new Error('usage: selftrain.mjs cycle ...');
  if (!a.dir) throw new Error('--dir required');
  const out = await runCycle(a);
  console.log(JSON.stringify(out.stats));
  console.log('wrote ' + a.dir + '/selfplay.pgn, dataset.jsonl, dataset.stats.json');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch(e => { console.error(e.message); process.exitCode = 1; });
