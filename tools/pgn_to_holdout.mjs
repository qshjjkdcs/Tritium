// Convert a PGN file into holdout.exe lines: "train|test id side uci ..."
// Usage: node tools/pgn_to_holdout.mjs data/human_sample.pgn [--side w] [--train-frac 0.8]
import { readFileSync } from 'node:fs';
import { Chess } from '../tools/node_modules/chess.js/dist/esm/chess.js';

const args = process.argv.slice(2);
const file = args[0];
if (!file) { console.error('usage: pgn_to_holdout.mjs <pgn> [--side w|b] [--train-frac 0.8]'); process.exit(2); }
let side = 'w', frac = 0.8;
for (let i = 1; i < args.length; i++) {
  if (args[i] === '--side') side = args[++i];
  if (args[i] === '--train-frac') frac = Number(args[++i]);
}
const text = readFileSync(file, 'utf8');
const raw = text.split(/\r?\n\s*\r?\n(?=\[)/).map(s => s.trim()).filter(Boolean);
const games = [];
for (let gi = 0; gi < raw.length; gi++) {
  if (/\[Variant \x22(?!Standard)/.test(raw[gi]) || /\[FEN \x22/.test(raw[gi])) continue;
  try {
    const c = new Chess();
    c.loadPgn(raw[gi]);
    const hist = c.history({ verbose: true });
    const movs = hist.map(m => m.lan || (m.from + m.to + (m.promotion || '')));
    if (movs.length < 4) continue;
    games.push({ id: 'g' + gi, movs });
  } catch { /* skip unparseable */ }
}
if (!games.length) { console.error('no games parsed'); process.exit(1); }
const nTrain = Math.max(1, Math.floor(games.length * frac));
const out = [];
for (let i = 0; i < nTrain; i++) out.push(`train ${games[i].id} ${side} ${games[i].movs.join(' ')}`);
for (let i = nTrain; i < games.length; i++) out.push(`test ${games[i].id} ${side} ${games[i].movs.join(' ')}`);
process.stdout.write(out.join('\n') + '\n');

