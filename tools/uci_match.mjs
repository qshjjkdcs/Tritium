#!/usr/bin/env node
// uci_match.mjs — UCI match runner. Install with npm ci --prefix tools --ignore-scripts.
//
// Usage:
//   node tools/uci_match.mjs --engine-a ./Tritium.exe --engine-b ./Tritium.exe \
//        --games 2 --movetime 50 --seed 1 [--openings openings.txt] [--max-plies 300]
//
// Openings are UCI position arguments (startpos or fen, optionally with moves).
// Seed selects the first opening, then each pair swaps colors on the same line.
// Odd game counts leave one unpaired game. Ply-limit draws are adjudications.
import { openingFor, playLine } from './match_rules.mjs';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Apply the time spent thinking to the side to move. An expired clock is a
// loss before the move's increment is awarded.
export function chargeClock(remainingMs, elapsedMs, incrementMs) {
  const left = remainingMs - Math.max(0, elapsedMs);
  if (left <= 0) return { remainingMs: 0, flagged: true };
  return { remainingMs: left + Math.max(0, incrementMs), flagged: false };
}

function parseArgs(argv) {
    const a = { engineA: './Tritium.exe', engineB: null, games: 2, movetime: 100, seed: 1,
              openings: null, maxPlies: 300, out: null, evalA: null, evalB: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (!argv[i + 1]?.trim() || argv[i + 1].startsWith('--'))
      throw new Error('Missing value for ' + k);
    if (k === '--engine-a') a.engineA = argv[++i];
    else if (k === '--engine-b') a.engineB = argv[++i];
    else if (k === '--games') a.games = Number(argv[++i]);
    else if (k === '--movetime') a.movetime = Number(argv[++i]);
    else if (k === '--seed') a.seed = Number(argv[++i]);
    else if (k === '--openings') a.openings = argv[++i];
    else if (k === '--max-plies') a.maxPlies = Number(argv[++i]);
    else if (k === '--out') a.out = argv[++i];
    else if (k === '--engine-a-eval') a.evalA = resolve(argv[++i]);
    else if (k === '--engine-b-eval') a.evalB = resolve(argv[++i]);
    else throw new Error('Unknown argument ' + k);
  }
  if (![a.games, a.movetime, a.maxPlies].every(n => Number.isSafeInteger(n) && n > 0)
      || !Number.isSafeInteger(a.seed)) throw new Error('Invalid match configuration');
  if (!a.engineB) a.engineB = a.engineA;
  if (!a.openings) a.openings = ['startpos'];
  else {
    a.openings = readFileSync(a.openings, 'utf8').split(/\r?\n/).map(s => s.trim())
      .filter(s => s && !s.startsWith('#'));
  }
  return a;
}

export class UciEngine {
  constructor(command, { options = {} } = {}) {
    const parts = existsSync(command) ? [command] : command.trim().split(/\s+/);
    this.options = { ...options };
    this.child = spawn(parts[0], parts.slice(1), { stdio: ['pipe', 'pipe', 'pipe'] });
    this.buf = '';
    this.waiters = [];
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk) => {
      this.buf += chunk;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        if (line) this._line(line);
      }
    });
    this.child.stderr.on('data', () => {});
    const fail = err => {
      this.failure = err;
      for (const w of this.waiters.splice(0)) w.reject(err);
    };
    this.child.on('error', fail);
    this.child.stdin.on('error', fail);
    this.child.on('close', code => fail(new Error('Engine closed with code ' + code)));
  }
  _line(line) {
    for (let i = 0; i < this.waiters.length; i++) {
      const w = this.waiters[i];
      const v = w.pred(line);
      if (v) { this.waiters.splice(i, 1); w.resolve(line); i--; }
    }
  }
  send(cmd) { this.child.stdin.write(cmd + '\n'); }
  waitFor(pred, timeoutMs = 20000) {
    if (this.failure) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => {
      const entry = { pred, reject: e => { clearTimeout(timer); reject(e); }, resolve: (v) => { clearTimeout(timer); resolve(v); } };
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter(w => w !== entry);
        reject(new Error('timeout waiting for engine output'));
      }, timeoutMs);
      this.waiters.push(entry);
    });
  }
  async init(onOptionResponse) {
    this.send('uci');
    await this.waitFor(l => l === 'uciok');
    for (const [name, value] of Object.entries(this.options)) {
      if (value === null || value === undefined || value === '') continue;
      this.send('setoption name ' + name + ' value ' + value);
    }
    const evalFile = this.options.EvalFile;
    let confirmed = false;
    let failed = false;
    this.send('isready');
    await this.waitFor(line => {
      if (evalFile) {
        if (line === 'info string EvalFile loaded ' + evalFile) confirmed = true;
        else if (/^info string EvalFile (?:failed|loaded)(?:\s|:|$)/.test(line)) failed = true;
      }
      onOptionResponse?.(line);
      return line === 'readyok';
    });
    if (evalFile && (!confirmed || failed)) {
      throw new Error('engine did not confirm requested EvalFile: ' + evalFile);
    }
  }
  async newGame() {
    this.send('ucinewgame');
    this.send('isready');
    await this.waitFor(l => l === 'readyok');
  }
  async bestMove(positionCmd, movetime) {
    this.send('position ' + positionCmd);
    this.send('go movetime ' + movetime);
    const line = await this.waitFor(l => /^bestmove\s/.test(l), movetime * 50 + 20000);
    const parts = line.split(/\s+/);
    return parts[1] || '(none)';
  }
  async bestMoveClock(positionCmd, { wtime, btime, winc = 0, binc = 0 }) {
    this.send('position ' + positionCmd);
    this.send(`go wtime ${wtime} btime ${btime} winc ${winc} binc ${binc}`);
    const timeout = Math.max(20000, Math.max(wtime, btime) + Math.max(winc, binc) + 60000);
    const line = await this.waitFor(l => /^bestmove\s/.test(l), timeout);
    const parts = line.split(/\s+/);
    return parts[1] || '(none)';
  }
  quit() {
    try { this.send('quit'); } catch {}
    setTimeout(() => { try { this.child.kill(); } catch {} }, 1000).unref();
  }
}

export async function playGame(engineAPath, engineBPath, opening, movetime, aIsWhite, maxPlies, optionsA = {}, optionsB = {}) {
  const white = new UciEngine(aIsWhite ? engineAPath : engineBPath, { options: aIsWhite ? optionsA : optionsB });
  const black = new UciEngine(aIsWhite ? engineBPath : engineAPath, { options: aIsWhite ? optionsB : optionsA });
  try {
    await white.init();
    await black.init();
    await white.newGame();
    await black.newGame();

    return await playLine(opening, maxPlies, (turn, position) =>
      (turn === 'w' ? white : black).bestMove(position, movetime));
  } finally {
    white.quit();
    black.quit();
  }
}

export async function playGameClock(engineAPath, engineBPath, opening, clock, aIsWhite, maxPlies,
                                    optionsA = {}, optionsB = {}) {
  if (!clock || !Number.isFinite(clock.baseMs) || !Number.isFinite(clock.incMs)
      || clock.baseMs <= 0 || clock.incMs < 0)
    throw new Error('invalid clock');
  const white = new UciEngine(aIsWhite ? engineAPath : engineBPath, { options: aIsWhite ? optionsA : optionsB });
  const black = new UciEngine(aIsWhite ? engineBPath : engineAPath, { options: aIsWhite ? optionsB : optionsA });
  const remaining = { w: Math.floor(clock.baseMs), b: Math.floor(clock.baseMs) };
  const increment = Math.floor(clock.incMs);
  try {
    await white.init();
    await black.init();
    await white.newGame();
    await black.newGame();
    const gameStarted = Date.now();
    try {
      const game = await playLine(opening, maxPlies, async (turn, position) => {
        const started = Date.now();
        const move = await (turn === 'w' ? white : black).bestMoveClock(position,
          { wtime: remaining.w, btime: remaining.b, winc: increment, binc: increment });
        const charge = chargeClock(remaining[turn], Date.now() - started, increment);
        if (charge.flagged) {
          const moves = position.includes(' moves ') ? position.split(' moves ')[1].split(' ') : [];
          throw { timeLoss: turn, moves, plies: moves.length };
        }
        remaining[turn] = charge.remainingMs;
        return move;
      });
      return { ...game, elapsedMs: Date.now() - gameStarted,
        remainingMs: { w: remaining.w, b: remaining.b } };
    } catch (error) {
      if (!error || !error.timeLoss) throw error;
      remaining[error.timeLoss] = 0;
      return { result: error.timeLoss === 'w' ? '0-1' : '1-0', reason: 'time-loss',
        plies: error.plies, moves: error.moves,
        elapsedMs: Date.now() - gameStarted, remainingMs: { w: remaining.w, b: remaining.b } };
    }
  } finally {
    white.quit();
    black.quit();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  let winsA = 0, winsB = 0, draws = 0;
  const records = [];
  const optionsA = args.evalA ? { EvalFile: args.evalA } : {};
  const optionsB = args.evalB ? { EvalFile: args.evalB } : {};

  for (let i = 0; i < args.games; i++) {
    const aIsWhite = i % 2 === 0;
    const opening = openingFor(args.openings, i, args.seed);
    const { result, plies, moves, reason } = await playGame(args.engineA, args.engineB, opening, args.movetime,
                                             aIsWhite, args.maxPlies, optionsA, optionsB);
    const aWon = (result === '1-0' && aIsWhite) || (result === '0-1' && !aIsWhite);
    const bWon = (result === '1-0' && !aIsWhite) || (result === '0-1' && aIsWhite);
    if (aWon) winsA++; else if (bWon) winsB++; else draws++;
    records.push({ i, aIsWhite, opening, result, plies, moves, reason });
    console.log(`game ${i + 1}/${args.games}: A ${aIsWhite ? 'white' : 'black'} result ${result} (${plies} plies)`);
  }

  const cutoffs = records.filter(r => r.reason === 'ply-limit').length;
  console.log('Ply-limit draws: ' + cutoffs + '. Elo is descriptive only. No strength inference.');
  if (args.games % 2) console.warn('Unpaired final game');
  const n = args.games;
  const scoreA = (winsA + 0.5 * draws) / n;
  const elo = scoreA > 0 && scoreA < 1 ? -400 * Math.log10(1 / scoreA - 1) : NaN;
  console.log(`\nA: +${winsA} -${winsB} =${draws}  score ${scoreA.toFixed(3)} (${(scoreA * 100).toFixed(1)}%)  elo diff ${isNaN(elo) ? 'n/a' : elo.toFixed(1)}`);

  if (args.out) writeFileSync(args.out, JSON.stringify({ args, winsA, winsB, draws, scoreA, records }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((e) => { console.error(e); process.exitCode = 1; });
