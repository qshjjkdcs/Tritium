#!/usr/bin/env node
// uci_match.mjs — minimal UCI engine-vs-engine match runner (no dependencies).
//
// Usage:
//   node tools/uci_match.mjs --engine-a ./Tritium.exe --engine-b ./Tritium.exe \
//        --games 2 --movetime 50 --seed 1 [--openings openings.txt] [--max-plies 300]
//
// Every game starts from `startpos` (or from an opening line), engines are
// restarted per game, colours alternate. Games end on bestmove (none)
// (checkmate/stalemate is decided from the engine's FEN) or by the max-plies
// cutoff (adjudicated draw).

import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

function parseArgs(argv) {
  const a = { engineA: './Tritium.exe', engineB: null, games: 2, movetime: 100, seed: 1,
              openings: null, maxPlies: 300, out: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--engine-a') a.engineA = argv[++i];
    else if (k === '--engine-b') a.engineB = argv[++i];
    else if (k === '--games') a.games = parseInt(argv[++i], 10);
    else if (k === '--movetime') a.movetime = parseInt(argv[++i], 10);
    else if (k === '--seed') a.seed = parseInt(argv[++i], 10);
    else if (k === '--openings') a.openings = argv[++i];
    else if (k === '--max-plies') a.maxPlies = parseInt(argv[++i], 10);
    else if (k === '--out') a.out = argv[++i];
  }
  if (!a.engineB) a.engineB = a.engineA;
  if (!a.openings) a.openings = ['startpos'];
  else {
    a.openings = readFileSync(a.openings, 'utf8').split(/\r?\n/).map(s => s.trim())
      .filter(s => s && !s.startsWith('#'));
  }
  return a;
}

class UciEngine {
  constructor(command) {
    const parts = command.trim().split(/\s+/);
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
    this.child.on('exit', () => { this.exited = true; });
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
    return new Promise((resolve, reject) => {
      const entry = { pred, resolve: (v) => { clearTimeout(timer); resolve(v); } };
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter(w => w !== entry);
        reject(new Error('timeout waiting for engine output'));
      }, timeoutMs);
      this.waiters.push(entry);
    });
  }
  async init() {
    this.send('uci');
    await this.waitFor(l => l === 'uciok');
    this.send('isready');
    await this.waitFor(l => l === 'readyok');
  }
  async newGame() {
    this.send('ucinewgame');
    this.send('isready');
    await this.waitFor(l => l === 'readyok');
  }
  async bestMove(positionCmd, movetime) {
    this.send('position ' + positionCmd);
    this.send('go movetime ' + movetime);
    const line = await this.waitFor(l => l.startsWith('bestmove'), movetime * 50 + 20000);
    const parts = line.split(/\s+/);
    return parts[1] || '(none)';
  }
  async fen(positionCmd) {
    this.send('position ' + positionCmd);
    this.send('d');
    const line = await this.waitFor(l => l.startsWith('FEN:'));
    return line.slice(4).trim();
  }
  quit() {
    try { this.send('quit'); } catch {}
    setTimeout(() => { try { this.child.kill(); } catch {} }, 1000).unref();
  }
}

// Is the side to move in check? (needs only the FEN board + side field)
function sideInCheck(fen) {
  const [boardStr, side] = fen.split(' ');
  const board = [];
  for (const rowStr of boardStr.split('/')) {
    const row = [];
    for (const ch of rowStr) {
      if (ch >= '1' && ch <= '8') for (let k = 0; k < +ch; k++) row.push('.');
      else row.push(ch);
    }
    board.push(row);
  }
  const isWhite = side === 'w';
  const mine = isWhite ? 'K' : 'k';
  let kr = -1, kf = -1;
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++)
    if (board[r][f] === mine) { kr = r; kf = f; }
  if (kr < 0) return false;
  const enemy = (ch) => ch !== '.' && (isWhite ? ch === ch.toLowerCase() : ch === ch.toUpperCase());
  const at = (r, f) => (r >= 0 && r < 8 && f >= 0 && f < 8) ? board[r][f] : '.';

  // pawns
  const pd = isWhite ? 1 : -1; // enemy pawn sits one rank in front (towards our side)
  for (const df of [-1, 1]) {
    const ch = at(kr + pd, kf + df);
    if (enemy(ch) && ch.toLowerCase() === 'p') return true;
  }
  // knights
  for (const [dr, df] of [[1,2],[2,1],[-1,2],[-2,1],[1,-2],[2,-1],[-1,-2],[-2,-1]]) {
    const ch = at(kr + dr, kf + df);
    if (enemy(ch) && ch.toLowerCase() === 'n') return true;
  }
  // king
  for (let dr = -1; dr <= 1; dr++) for (let df = -1; df <= 1; df++) {
    if (!dr && !df) continue;
    const ch = at(kr + dr, kf + df);
    if (enemy(ch) && ch.toLowerCase() === 'k') return true;
  }
  // bishops / queens
  for (const [dr, df] of [[1,1],[1,-1],[-1,1],[-1,-1]]) {
    let r = kr + dr, f = kf + df;
    while (r >= 0 && r < 8 && f >= 0 && f < 8) {
      const ch = board[r][f];
      if (ch !== '.') {
        if (enemy(ch) && (ch.toLowerCase() === 'b' || ch.toLowerCase() === 'q')) return true;
        break;
      }
      r += dr; f += df;
    }
  }
  // rooks / queens
  for (const [dr, df] of [[1,0],[-1,0],[0,1],[0,-1]]) {
    let r = kr + dr, f = kf + df;
    while (r >= 0 && r < 8 && f >= 0 && f < 8) {
      const ch = board[r][f];
      if (ch !== '.') {
        if (enemy(ch) && (ch.toLowerCase() === 'r' || ch.toLowerCase() === 'q')) return true;
        break;
      }
      r += dr; f += df;
    }
  }
  return false;
}

async function playGame(engineAPath, engineBPath, opening, movetime, aIsWhite, maxPlies) {
  const white = new UciEngine(aIsWhite ? engineAPath : engineBPath);
  const black = new UciEngine(aIsWhite ? engineBPath : engineAPath);
  try {
    await white.init();
    await black.init();
    await white.newGame();
    await black.newGame();

    const moves = [];
    let result = null;

    for (let ply = 0; ply < maxPlies; ply++) {
      const stm = (ply % 2 === 0) ? white : black;
      const posCmd = opening + (moves.length ? ' moves ' + moves.join(' ') : '');
      const mv = await stm.bestMove(posCmd, movetime);
      if (!mv || mv === '(none)' || mv === '0000') {
        const fen = await stm.fen(posCmd);
        result = sideInCheck(fen) ? ((ply % 2 === 0) ? '0-1' : '1-0') : '1/2-1/2';
        break;
      }
      moves.push(mv);
    }
    if (!result) result = '1/2-1/2'; // max plies -> adjudicated draw
    return { result, plies: moves.length, moves };
  } finally {
    white.quit();
    black.quit();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  let winsA = 0, winsB = 0, draws = 0;
  const records = [];

  for (let i = 0; i < args.games; i++) {
    const aIsWhite = i % 2 === 0;
    const opening = args.openings[i % args.openings.length];
    const { result, plies } = await playGame(args.engineA, args.engineB, opening, args.movetime,
                                             aIsWhite, args.maxPlies);
    const aWon = (result === '1-0' && aIsWhite) || (result === '0-1' && !aIsWhite);
    const bWon = (result === '1-0' && !aIsWhite) || (result === '0-1' && aIsWhite);
    if (aWon) winsA++; else if (bWon) winsB++; else draws++;
    records.push({ i, aIsWhite, opening, result, plies });
    console.log(`game ${i + 1}/${args.games}: A ${aIsWhite ? 'white' : 'black'} result ${result} (${plies} plies)`);
  }

  const n = args.games;
  const scoreA = (winsA + 0.5 * draws) / n;
  const elo = scoreA > 0 && scoreA < 1 ? -400 * Math.log10(1 / scoreA - 1) : NaN;
  console.log(`\nA: +${winsA} -${winsB} =${draws}  score ${scoreA.toFixed(3)} (${(scoreA * 100).toFixed(1)}%)  elo diff ${isNaN(elo) ? 'n/a' : elo.toFixed(1)}`);

  if (args.out) writeFileSync(args.out, JSON.stringify({ args, winsA, winsB, draws, scoreA, records }, null, 2));
}

main().catch((e) => { console.error(e); process.exit(1); });
