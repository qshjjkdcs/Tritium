#!/usr/bin/env node
// Tritium 200 — a deliberately weak UCI "200-Elo class" comparison baseline.
//
// It plays a uniformly random LEGAL move (rules via the vendored chess.js).
// No search, no evaluation, no opening book. The exact rating depends on the
// pool/time control; "200" is a nominal class label, not a measured Elo.
//
// Runs on any platform with Node.js >= 18 (Windows, macOS, Linux).
//   node baseline200/tritium200.mjs
// or use the launchers: tritium200.cmd (Windows), tritium200.sh (macOS/Linux).
import { Chess } from './vendor/chess.js';

const NAME = 'Tritium 200 baseline';
let game = new Chess();
let pending = null; // setTimeout handle for the current "go"
let delayMs = 50;

function send(line) { process.stdout.write(line + '\n'); }

function legalMoves() {
  try { return game.moves({ verbose: true }); } catch { return []; }
}

function pickMove() {
  const moves = legalMoves();
  if (!moves.length) return null;
  const m = moves[Math.floor(Math.random() * moves.length)];
  return m.lan || (m.from + m.to + (m.promotion || ''));
}

function emitBestmove() {
  const mv = pickMove();
  send('bestmove ' + (mv || '0000'));
}

function parsePosition(tokens) {
  // tokens: everything after "position"
  let i = 0;
  if (tokens[0] === 'startpos') { game = new Chess(); i = 1; }
  else if (tokens[0] === 'fen') {
    const fen = tokens.slice(1, 7).join(' ');
    try { game = new Chess(fen); } catch { game = new Chess(); }
    i = 7;
  } else return;
  if (tokens[i] === 'moves') {
    for (let j = i + 1; j < tokens.length; j++) {
      const s = tokens[j];
      try { game.move({ from: s.slice(0, 2), to: s.slice(2, 4), promotion: s[4] }); }
      catch { /* ignore an illegal replay token */ }
    }
  }
}

function startGo() {
  if (pending) { clearTimeout(pending); pending = null; }
  if (!legalMoves().length) { send('bestmove 0000'); return; }
  pending = setTimeout(() => { pending = null; emitBestmove(); }, Math.max(0, delayMs));
}

function stopThinking() {
  if (!pending) return;
  clearTimeout(pending);
  pending = null;
  emitBestmove();
}

function handle(line) {
  const tokens = line.trim().split(/\s+/);
  const cmd = tokens[0];
  switch (cmd) {
    case 'uci':
      send('id name ' + NAME);
      send('id author Tritium project (baseline200)');
      send('option name DelayMs type spin default 50 min 0 max 2000');
      send('uciok');
      break;
    case 'isready': send('readyok'); break;
    case 'ucinewgame': stopThinking(); game = new Chess(); break;
    case 'position': parsePosition(tokens.slice(1)); break;
    case 'go': startGo(); break;
    case 'stop': stopThinking(); break;
    case 'quit': if (pending) { clearTimeout(pending); pending = null; } process.exit(0); break;
    case 'setoption': {
      const rest = tokens.slice(1);
      const vi = rest.indexOf('value');
      if (vi > 0) {
        const name = rest.slice(1, vi).join(' ');
        const value = rest.slice(vi + 1).join(' ');
        if (name === 'DelayMs') delayMs = Math.max(0, Math.min(2000, Number(value) || 0));
      }
      break;
    }
    default: break; // debug, ponderhit, register, ... are ignored
  }
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  buffer += chunk;
  let i;
  while ((i = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, i).trim();
    buffer = buffer.slice(i + 1);
    if (line) handle(line);
  }
});
process.stdin.on('end', () => { if (pending) clearTimeout(pending); process.exit(0); });
