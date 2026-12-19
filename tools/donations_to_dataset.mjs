// Bridge: donated games (data/donations.jsonl from the GUI opt-in) -> training
// dataset statistics via the dataset builder.
// Usage: node tools/donations_to_dataset.mjs [donations.jsonl]
import { readFileSync } from 'node:fs';
import { buildDataset } from './training_dataset.mjs';

const file = process.argv[2] || 'data/donations.jsonl';
let lines;
try { lines = readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split('\n').filter(Boolean); }
catch (e) { console.error('cannot read donations file: ' + e.message); process.exit(1); }
const pgn = lines.map(l => { try { return JSON.parse(l).pgn || ''; } catch { return ''; } }).filter(Boolean).join('\n\n');
const { stats } = buildDataset(pgn, { valFrac: 0.1, testFrac: 0.1 });
console.log(JSON.stringify({ donations: lines.length, ...stats }));
