// UCI robustness fuzz gate (M2): throw malformed commands at the engine, then
// require it to still answer isready and return a legal bestmove.
import { spawn } from 'node:child_process';
import { Chess } from 'chess.js';

class Engine {
  constructor(path) {
    this.child = spawn(path, [], { stdio: ['pipe', 'pipe', 'inherit'] });
    this.buf = '';
    this.queue = [];
    this.waiters = [];
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', chunk => {
      this.buf += chunk;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        if (line) { this.queue.push(line); this._drain(); }
      }
    });
  }
  _drain() {
    while (this.waiters.length && this.queue.length) this.waiters.shift()(this.queue.shift());
  }
  nextLine(timeoutMs = 20000) {
    if (this.queue.length) return Promise.resolve(this.queue.shift());
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      const wrapped = v => { clearTimeout(timer); resolve(v); };
      this.waiters.push(wrapped);
    });
  }
  send(cmd) { this.child.stdin.write(cmd + '\n'); }
}

const e = new Engine(process.argv[2] || './Tritium');
e.send('uci');
for (;;) if ((await e.nextLine()) === 'uciok') break;
e.send('isready');
for (;;) if ((await e.nextLine()) === 'readyok') break;

// Require explicit rejection before a malformed benchmark can start a search.
for (const args of ['1 1 1x', '', '1', '1 1', '0 1 1', '-1 1 1', '1 0 1',
                    '1 1 0', '1 1 -1', '1 -1 1', '1 1 1025', '1 33554433 1',
                    '2147483648 1 1', '1 1 1 extra']) {
  e.send('benccch ' + args);
  e.send('isready');
  if (await e.nextLine() !== 'info string invalid benccch arguments'
      || await e.nextLine() !== 'readyok') {
    e.child.kill();
    throw new Error('benchmark rejection failed for ' + args);
  }
}

const fuzz = [
  'foobar', 'xyzzy 123', '## comment',
  'go depth x', 'go depth -1', 'go movetime -1', 'go wtime abc', 'go nodes 0',
  'go perft 1 extra', 'position fen 8/8/8/8/8/8/8/8 w - - 0 1', 'position fen banana',
  'position startpos moves e2e5', 'setoption name Bogus value 1',
  'setoption name Threads value abc', 'setoption name Hash value -1',
  'd', 'eval', 'ucinewgame', 'stop',
  'go depth 2', 'go depth 1', 'go movetime 5',
];
let seed = 12345;
function rnd() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }
const count = 120;
const searchCmds = new Set(['go depth 2', 'go depth 1', 'go movetime 5']);
for (let i = 0; i < count; i++) {
  const cmd = fuzz[Math.floor(rnd() * fuzz.length)];
  e.send(cmd);
  if (searchCmds.has(cmd)) {
    // let the engine finish short searches before the next command
    for (;;) { const l = await e.nextLine(15000); if (l.startsWith('bestmove ')) break; }
  }
}
// everything must still be responsive
e.send('isready');
for (;;) if ((await e.nextLine(15000)) === 'readyok') break;
e.send('position startpos');
e.send('go depth 2');
let best = null;
for (;;) { const l = await e.nextLine(15000); if (l.startsWith('bestmove ')) { best = l.split(/\s+/)[1]; break; } }
const legal = new Chess().moves({ verbose: true }).some(m => m.lan === best);
if (!legal) throw new Error('illegal bestmove after fuzz: ' + best);
console.log(`fuzz_uci: ${count} malformed commands, still responsive, bestmove ${best} legal`);
e.send('quit');
await new Promise(r => e.child.on('close', r));
