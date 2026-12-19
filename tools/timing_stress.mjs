// Timing stress gate: verify bestmove arrives promptly and legally under
// several time controls. Bounds are deliberately generous (CI-safe), not
// latency measurements.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { Chess } from 'chess.js';

const engine = spawn(process.argv[2] || './Tritium', [], { stdio: ['pipe', 'pipe', 'inherit'] });
const lines = createInterface({ input: engine.stdout })[Symbol.asyncIterator]();
let command = '';
function send(text) { command = text; engine.stdin.write(text + '\n'); }
async function until(pattern) {
  for (;;) {
    const { value, done } = await lines.next();
    if (done) throw new Error('Unexpected EOF after ' + command);
    if (pattern.test(value)) return value;
  }
}

send('uci');
await until(/^uciok$/);
send('isready');
await until(/^readyok$/);
send('ucinewgame');
send('isready');
await until(/^readyok$/);

const board = new Chess();
const cases = [
  ['movetime 50', 3000],
  ['movetime 100', 4000],
  ['movetime 250', 6000],
  ['wtime 1000 btime 1000', 4000],
  ['wtime 500 winc 0 btime 500 binc 0 movestogo 10', 4000],
  ['depth 3', 6000],
];
let checked = 0;
for (const [limit, bound] of cases) {
  for (let rep = 0; rep < 3; rep++) {
    send('position startpos');
    const t0 = Date.now();
    send('go ' + limit);
    const last = await until(/^bestmove /);
    const dt = Date.now() - t0;
    const mv = last.split(/\s+/)[1];
    const legal = board.moves({ verbose: true }).some(m => m.lan === mv);
    if (!legal) throw new Error(`illegal bestmove ${mv} for go ${limit}`);
    if (dt > bound) throw new Error(`go ${limit} took ${dt}ms (bound ${bound}ms)`);
    console.log(`go ${limit} -> ${mv} in ${dt}ms (rep ${rep + 1})`);
    checked++;
  }
}
send('quit');
await new Promise(r => engine.on('close', r));
console.log(`timing_stress: ${checked} runs OK`);
