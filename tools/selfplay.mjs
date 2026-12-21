// Self-play generator for the self-training pipeline: one engine plays itself
// over openings; writes PGNs with provenance (versionId, opening, termination).
import { Chess } from 'chess.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { UciEngine } from './uci_match.mjs';
import { playLine } from './match_rules.mjs';

function applyLan(board, lan) {
  const mv = { from: lan.slice(0, 2), to: lan.slice(2, 4) };
  if (lan.length > 4) mv.promotion = lan[4];
  return board.move(mv);
}

export function openingBoard(opening) {
  const f = opening.trim().split(/\s+/);
  if (f[0] !== 'startpos') throw new Error('selfplay supports startpos openings only');
  const b = new Chess();
  if (f[1] === 'moves') for (const m of f.slice(2)) applyLan(b, m);
  return b;
}

export function selfPlayPgn({ opening, moves, result, reason, versionId, gameId = 0 }) {
  const b = openingBoard(opening);
  b.header('Event', 'Tritium self-play', 'Site', 'Local', 'Round', String(gameId + 1),
    'White', 'Tritium ' + versionId, 'Black', 'Tritium ' + versionId,
    'Result', result, 'Termination', reason || 'unknown');
  for (const m of moves) applyLan(b, m);
  return b.pgn({ maxWidth: 88 });
}

export async function selfPlayGame(engineCmd, { opening = 'startpos', movetime = 50, maxPlies = 200, versionId = 'v0', gameId = 0, evalFile = null } = {}) {
  const engine = new UciEngine(engineCmd, { options: evalFile ? { EvalFile: evalFile } : {} });
  try {
    await engine.init();
    await engine.newGame();
    const out = await playLine(opening, maxPlies, (turn, position) => engine.bestMove(position, movetime));
    const pgn = selfPlayPgn({ opening, moves: out.moves, result: out.result, reason: out.reason, versionId, gameId });
    return { ...out, pgn, gameId };
  } finally { engine.quit(); }
}

function parseArgs(argv) {
  const a = { engine: './Tritium.exe', games: 1, movetime: 50, maxPlies: 200, version: 'v0', out: 'selfplay.pgn', openings: null, evalFile: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (argv[i + 1] === undefined) throw new Error('missing value for ' + k);
    if (k === '--engine') a.engine = argv[++i];
    else if (k === '--games') a.games = Number(argv[++i]);
    else if (k === '--movetime') a.movetime = Number(argv[++i]);
    else if (k === '--max-plies') a.maxPlies = Number(argv[++i]);
    else if (k === '--version') a.version = argv[++i];
    else if (k === '--out') a.out = argv[++i];
    else if (k === '--openings') a.openings = argv[++i];
    else if (k === '--eval-file') a.evalFile = argv[++i];
    else throw new Error('unknown argument: ' + k);
  }
  return a;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const openings = a.openings ? readFileSync(a.openings, 'utf8').split(/\r?\n/).map(s => s.trim()).filter(Boolean) : ['startpos'];
  const games = [];
  for (let i = 0; i < a.games; i++) {
    const opening = openings[i % openings.length];
    const g = await selfPlayGame(a.engine, { opening, movetime: a.movetime, maxPlies: a.maxPlies, versionId: a.version, gameId: i, evalFile: a.evalFile });
    games.push({ gameId: i, opening, result: g.result, reason: g.reason, plies: g.plies, pgn: g.pgn });
    console.log('game ' + (i + 1) + '/' + a.games + ': ' + g.result + ' (' + g.reason + ', ' + g.plies + ' plies)');
  }
  writeFileSync(a.out, games.map(g => g.pgn).join('\n\n') + '\n');
  writeFileSync(a.out + '.json', JSON.stringify(games.map(({ pgn, ...rest }) => rest), null, 1));
  console.log('wrote ' + a.out + ' (' + games.length + ' games)');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch(e => { console.error(e.message); process.exitCode = 1; });
