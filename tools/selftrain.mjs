// Self-training cycle orchestrator.
// Stage 1: cycle   — self-play -> dataset
// Stage 2: evaluate — uci_match champion vs candidate -> paired-bootstrap gate
// Usage:
//   node tools/selftrain.mjs cycle --engine ./Tritium.exe --version v0001
//        --dir runs/v0001 --games 4 --movetime 50 --max-plies 200 --seed 1
//   node tools/selftrain.mjs evaluate --champion ./Tritium.exe --candidate ./cand.exe
//        --dir runs/eval1 --games 8 --movetime 50 --seed 1
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { selfPlayGame } from './selfplay.mjs';
import { buildDataset } from './training_dataset.mjs';
import { candidatePairScores, acceptance } from './promotion_gate.mjs';
import { prepareTraining, warmStartRecipe, INITIAL_LOSS_WEIGHTS, multiFidelityPlan, pbtPopulation } from './selftrain_prepare.mjs';
import { promote, reject } from './version_registry.mjs';

export async function runCycle({ engine = './Tritium.exe', version = 'v0', dir, games = 1, movetime = 50, maxPlies = 200, seed = 1, openings = null, evalFile = null } = {}) {
  if (!dir) throw new Error('dir required');
  mkdirSync(dir, { recursive: true });
  const pgns = [], metas = [];
  const list = Array.isArray(openings) && openings.length ? openings : null;
  for (let i = 0; i < games; i++) {
    const o = list ? list[i % list.length] : null;
    const opening = !o ? 'startpos' : (typeof o === 'string' ? o : o.opening);
    const g = await selfPlayGame(engine, { opening, movetime, maxPlies, versionId: version, gameId: i, evalFile });
    pgns.push(g.pgn);
    metas.push({ gameId: i, opening, result: g.result, reason: g.reason, plies: g.plies });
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

// Evaluate a candidate against the champion: uci_match (A=champion, B=candidate)
// -> candidate pair scores -> paired-bootstrap acceptance gate.
export function evaluateMatch({ champion, candidate, dir, games = 8, movetime = 50, seed = 1 }) {
  if (!champion || !candidate || !dir) throw new Error('champion, candidate and dir required');
  mkdirSync(dir, { recursive: true });
  const out = join(dir, 'match.json');
  execFileSync(process.execPath, ['tools/uci_match.mjs', '--engine-a', champion, '--engine-b', candidate,
    '--games', String(games), '--movetime', String(movetime), '--seed', String(seed), '--out', out], { stdio: 'inherit' });
  const m = JSON.parse(readFileSync(out, 'utf8'));
  if (m.records.length % 2) throw new Error('need an even number of games (colour-reversed pairs)');
  const pairs = candidatePairScores(m.records);
  const gate = acceptance(pairs);
  const report = { ...gate, pairs, winsA: m.winsA, winsB: m.winsB, draws: m.draws };
  writeFileSync(join(dir, 'evaluation.json'), JSON.stringify(report, null, 1));
  return report;
}

function parseArgs(argv) {
  const a = { cmd: argv[0], engine: './Tritium.exe', version: 'v0', dir: null, games: 1, movetime: 50, maxPlies: 200, seed: 1, evalFile: null };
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
    else if (k === '--focus') a.focus = JSON.parse(argv[i + 1]);
    else if (k === '--floor') a.floor = Number(argv[i + 1]);
    else if (k === '--openings') a.openings = argv[i + 1];
    else if (k === '--champion') a.champion = argv[i + 1];
    else if (k === '--candidate') a.candidate = argv[i + 1];
    else if (k === '--state') a.state = argv[i + 1];
    else if (k === '--id') a.id = argv[i + 1];
    else if (k === '--eval-file') a.evalFile = argv[i + 1];
    else throw new Error('unknown argument: ' + k);
  }
  return a;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (a.cmd === 'evaluate') {
    const r = evaluateMatch({ champion: a.champion, candidate: a.candidate, dir: a.dir, games: a.games, movetime: a.movetime, seed: a.seed });
    console.log(JSON.stringify({ accepted: r.accepted, score: r.score, elo: r.elo, elo95: r.elo95 }));
    if (a.state && a.id) {
      const reg = JSON.parse(readFileSync(a.state, 'utf8'));
      if (r.accepted) promote(reg, a.id); else reject(reg, a.id);
      writeFileSync(a.state, JSON.stringify(reg, null, 1));
      console.log('registry ' + a.id + ' -> ' + (r.accepted ? 'champion' : 'rejected'));
    }
    return;
  }
  if (a.cmd === 'prepare') {
    if (!a.dir) throw new Error('--dir required');
    const ds = readFileSync(join(a.dir, 'dataset.jsonl'), 'utf8').split('\n').filter(Boolean).map(JSON.parse);
    const metas = JSON.parse(readFileSync(join(a.dir, 'selfplay.meta.json'), 'utf8'));
    const r = prepareTraining(ds, metas, { focus: a.focus || {}, floor: a.floor ?? 0.2 });
    writeFileSync(join(a.dir, 'training.jsonl'), r.examples.map(e => JSON.stringify(e)).join('\n') + '\n');
    writeFileSync(join(a.dir, 'recipe.json'), JSON.stringify({ focus: a.focus || {}, floor: a.floor ?? 0.2, phaseCounts: r.phaseCounts, lr: warmStartRecipe(), lossWeights: INITIAL_LOSS_WEIGHTS, multiFidelity: multiFidelityPlan(12), pbt: { population: pbtPopulation(), fraction: 0.25, perturb: 0.2 } }, null, 1));
    console.log(JSON.stringify(r.phaseCounts));
    return;
  }
  if (a.cmd !== 'cycle') throw new Error('usage: selftrain.mjs cycle ... | evaluate ...');
  if (!a.dir) throw new Error('--dir required');
  if (typeof a.openings === 'string') a.openings = JSON.parse(readFileSync(a.openings, 'utf8'));
  const out = await runCycle(a);
  console.log(JSON.stringify(out.stats));
  console.log('wrote ' + a.dir + '/selfplay.pgn, dataset.jsonl, dataset.stats.json');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch(e => { console.error(e.message); process.exitCode = 1; });
