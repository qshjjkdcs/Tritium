// HumanLike mode gate (M9): options exist, the mode announces itself, the
// search depth is capped per skill, bestmove is legal and deterministic for
// the same position, and disabling restores the requested depth.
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
  nextLine(timeoutMs = 30000) {
    if (this.queue.length) return Promise.resolve(this.queue.shift());
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      const wrapped = v => { clearTimeout(timer); resolve(v); };
      this.waiters.push(wrapped);
    });
  }
  send(cmd) { this.child.stdin.write(cmd + '\n'); }
}

const engine = new Engine(process.argv[2] || './Tritium');
engine.send('uci');
const options = [];
for (;;) {
  const l = await engine.nextLine();
  if (l === 'uciok') break;
  if (l.startsWith('option ')) options.push(l);
}
engine.send('isready');
for (;;) if ((await engine.nextLine()) === 'readyok') break;

const has = (re, what) => {
  if (!options.some(l => re.test(l))) throw new Error('missing option ' + what);
};
has(/^option name HumanLike type check default false$/, 'HumanLike');
has(/^option name HumanSkill type combo default casual var beginner var casual var intermediate var advancedclub var expert var master$/, 'HumanSkill');
has(/^option name HumanStyle type combo default balanced var balanced var aggressive var conservative var positional var material-oriented var risk-taking var simplification var complication$/, 'HumanStyle');
console.log('humanlike options present');

async function go(depth) {
  engine.send('position startpos');
  engine.send('go depth ' + depth);
  const lines = [];
  for (;;) {
    const l = await engine.nextLine();
    lines.push(l);
    if (l.startsWith('bestmove ')) break;
  }
  const depths = lines.filter(l => l.startsWith('info depth ')).map(l => Number(l.split(' ')[2]));
  const best = lines[lines.length - 1].split(/\s+/)[1];
  return { lines, maxDepth: Math.max(...depths), best };
}

const legal = best => new Chess().moves({ verbose: true }).some(m => m.lan === best);

engine.send('setoption name HumanLike value true');
engine.send('setoption name HumanSkill value beginner');
engine.send('setoption name HumanStyle value aggressive');
engine.send('ucinewgame');
let r = await go(20);
if (!r.lines.some(l => l.includes('info string HumanLike mode active'))) throw new Error('no active message');
if (r.maxDepth > 2) throw new Error('beginner depth cap not applied: ' + r.maxDepth);
if (!legal(r.best)) throw new Error('illegal bestmove ' + r.best);
console.log('beginner: max depth', r.maxDepth, 'best', r.best);

engine.send('setoption name HumanSkill value master');
engine.send('ucinewgame');
r = await go(20);
if (r.maxDepth > 12 || r.maxDepth < 8) throw new Error('master depth cap unexpected: ' + r.maxDepth);
console.log('master: max depth', r.maxDepth, 'best', r.best);

engine.send('ucinewgame');
const r2 = await go(20);
if (r2.best !== r.best) throw new Error('not deterministic: ' + r.best + ' vs ' + r2.best);
console.log('deterministic bestmove', r.best);

engine.send('setoption name HumanLike value false');
engine.send('ucinewgame');
r = await go(5);
if (r.maxDepth !== 5) throw new Error('depth not restored when disabled: ' + r.maxDepth);
console.log('disabled: max depth', r.maxDepth, 'best', r.best);

engine.send('quit');
await new Promise(resolve => engine.child.on('close', resolve));
console.log('humanlike_gate: OK');

