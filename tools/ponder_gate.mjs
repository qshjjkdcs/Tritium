// Ponder gate: verify UCI ponder/ponderhit/stop semantics.
//  - `go ponder ...` must not emit bestmove on its own
//  - `ponderhit` switches to normal time management (clock starts then)
//  - `stop` during ponder produces a bestmove promptly
import { spawn } from 'node:child_process';

class Engine {
  constructor(path) {
    this.child = spawn(path, [], { stdio: ['pipe', 'pipe', 'inherit'] });
    this.buf = '';
    this.waiters = [];
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', chunk => {
      this.buf += chunk;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        if (line) this._line(line);
      }
    });
  }
  _line(line) {
    for (let i = 0; i < this.waiters.length; i++) {
      const w = this.waiters[i];
      if (w.pred(line)) { this.waiters.splice(i, 1); w.resolve(line); i--; }
    }
  }
  send(text) { this.child.stdin.write(text + '\n'); }
  waitFor(pred, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      const w = { pred, resolve };
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter(x => x !== w);
        reject(new Error('timeout waiting for engine output'));
      }, timeoutMs);
      const orig = w.resolve;
      w.resolve = v => { clearTimeout(timer); resolve(v); };
      this.waiters.push(w);
    });
  }
}

const delay = ms => new Promise(r => setTimeout(r, ms));
const engine = new Engine(process.argv[2] || './Tritium');

engine.send('uci');
await engine.waitFor(l => l === 'uciok');
engine.send('isready');
await engine.waitFor(l => l === 'readyok');

// 1) ponder does not emit bestmove on its own; ponderhit starts the clock.
{
  engine.send('position startpos');
  engine.send('go ponder wtime 1000 btime 1000');
  const pending = engine.waitFor(l => l.startsWith('bestmove '));
  const early = await Promise.race([
    pending.then(l => ({ line: l })),
    delay(400).then(() => ({ timeout: true })),
  ]);
  if (early.line) throw new Error('bestmove emitted before ponderhit: ' + early.line);
  console.log('ponder: no bestmove within 400ms (expected)');
  const t0 = Date.now();
  engine.send('ponderhit');
  const line = await pending;
  const dt = Date.now() - t0;
  console.log(`ponderhit -> ${line} in ${dt}ms`);
  if (dt > 4000) throw new Error('ponderhit search did not stop in time: ' + dt + 'ms');
  if (line.split(/\s+/)[1] === '0000' || !line.split(/\s+/)[1]) throw new Error('no move: ' + line);
}

// 2) stop during ponder produces a bestmove.
{
  engine.send('ucinewgame');
  engine.send('isready');
  await engine.waitFor(l => l === 'readyok');
  engine.send('position startpos');
  engine.send('go ponder wtime 1000 btime 1000');
  const pending = engine.waitFor(l => l.startsWith('bestmove '));
  const early = await Promise.race([
    pending.then(l => ({ line: l })),
    delay(300).then(() => ({ timeout: true })),
  ]);
  if (early.line) throw new Error('bestmove emitted while pondering');
  const t0 = Date.now();
  engine.send('stop');
  const line = await pending;
  const dt = Date.now() - t0;
  console.log(`stop during ponder -> ${line} in ${dt}ms`);
  if (dt > 3000) throw new Error('stop during ponder too slow: ' + dt + 'ms');
}

// Finished work must sleep until released, including terminal roots.
// Register before sending so a fast response cannot escape detection.
engine.send('setoption name Threads value 2');
for (const [position, limit, release, expected] of [
  ['startpos', 'depth 1', 'ponderhit', /^bestmove [a-h][1-8][a-h][1-8]$/],
  ['startpos', 'nodes 1', 'stop', /^bestmove [a-h][1-8][a-h][1-8]$/],
  ['fen 7k/6Q1/6K1/8/8/8/8/8 b - - 0 1', 'depth 1', 'ponderhit', /^bestmove 0000$/],
]) {
  engine.send('position ' + position);
  const pending = engine.waitFor(l => l.startsWith('bestmove '), 3000);
  engine.send('go ponder ' + limit);
  const early = await Promise.race([pending, delay(150)]);
  if (early) throw new Error('premature ' + limit + ' ' + early);
  const ready = engine.waitFor(l => l === 'readyok', 3000);
  engine.send('isready');
  await ready;
  engine.send(release);
  const result = await pending;
  if (!expected.test(result)) throw new Error('bad result ' + result);
}

// Quit must wake a completed ponder even without a hit.
engine.send('position startpos');
engine.send('go ponder depth 1');
await delay(100);
engine.send('quit');
const timeout = setTimeout(() => engine.child.kill(), 3000);
const code = await new Promise(r => engine.child.on('close', r));
clearTimeout(timeout);
if (code !== 0) throw new Error('unclean ponder shutdown');
console.log('ponder_gate: OK');
