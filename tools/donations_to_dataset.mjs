// Bridge: donated games (data/donations.jsonl from the GUI opt-in) -> training
// dataset statistics via the dataset builder.
// Usage: node tools/donations_to_dataset.mjs [donations.jsonl]
import { readFileSync } from 'node:fs';
import { buildDataset } from './training_dataset.mjs';

import { parseQueue } from './donation_queue.mjs';

const file = process.argv[2] || 'data/donations.jsonl';
let games;
try { games = parseQueue(readFileSync(file, 'utf8')); }
catch { console.error('Unreadable or malformed donation queue'); process.exit(1); }
const pgn = games.join('\n\n');
const { stats } = buildDataset(pgn, { valFrac: 0.1, testFrac: 0.1 });
console.log(JSON.stringify({ donations: games.length, ...stats }));
