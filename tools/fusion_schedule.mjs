// Set/cancel a local scheduled training start for Fusion (volunteer convenience).
// Usage: node tools/fusion_schedule.mjs "2026-12-23 09:00" [--dir <Fusion folder>]
//        node tools/fusion_schedule.mjs --cancel [--dir <Fusion folder>]
// The GUI reads <dir>/fusion-schedule.txt (epoch milliseconds) when Start is pressed;
// the worker waits in state=scheduled and starts at that local time even if the
// Fusion window is closed. A past time starts immediately (catch-up).
import { writeFileSync, rmSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2);
const di = argv.indexOf('--dir');
const dir = di >= 0 ? resolve(argv[di + 1]) : join(dirname(fileURLToPath(import.meta.url)), '..');
const path = join(dir, 'fusion-schedule.txt');
if (argv.includes('--cancel')) { rmSync(path, { force: true }); console.log('schedule cancelled: ' + path); process.exit(0); }
const text = argv[0] && argv[0] !== '--dir' ? argv[0] : '';
if (!text) { console.error('usage: fusion_schedule.mjs "YYYY-MM-DD HH:MM" [--dir <Fusion folder>] | --cancel'); process.exit(2); }
const ms = /^\d+$/.test(text) ? Number(text) : Date.parse(text);
if (!Number.isFinite(ms)) { console.error('invalid date/time: ' + text); process.exit(2); }
writeFileSync(path, String(Math.trunc(ms)) + '\n');
console.log('scheduled local start: ' + new Date(ms).toString() + ' (' + ms + ' ms)');
console.log('Press Start in Fusion to arm it; closing Fusion after that leaves the scheduled worker running. File: ' + path);
