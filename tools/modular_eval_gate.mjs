// Modular evaluator gate: with ModularEval=true the search must produce the
// same bestmove, score and node count as the default (incremental) evaluator
// path (value-identical when Contempt is 0).
import { spawn } from 'node:child_process';

class Engine {
  constructor(path) {
    this.child = spawn(path, [], { stdio: ['pipe', 'pipe', 'inherit'] });
    this.buf = '';
    this.queue = [];
    this.waiter = null;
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
    if (!this.waiter) return;
    while (this.queue.length) {
      const line = this.queue.shift();
      if (this.waiter.pred(line)) {
        const w = this.waiter;
        this.waiter = null;
        w.resolve(line);
        return;
      }
    }
  }
  send(text) { this.child.stdin.write(text + '\n'); }
  waitFor(pred, timeoutMs = 60000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiter = null;
        reject(new Error('timeout waiting for engine output'));
      }, timeoutMs);
      this.waiter = { pred, resolve: v => { clearTimeout(timer); resolve(v); } };
      this._drain();
    });
  }
  async search(positionCmd, depth) {
    this.send('position ' + positionCmd);
    this.send('go depth ' + depth);
    let lastInfo = null;
    for (;;) {
      const line = await this.waitFor(l => l.startsWith('bestmove ') || l.startsWith('info '));
      if (line.startsWith('bestmove ')) return { bestmove: line.split(/\s+/)[1], info: lastInfo };
      lastInfo = line;
    }
  }
}

const engine = new Engine(process.argv[2] || './Tritium');
engine.send('uci');
const option = await engine.waitFor(l => l.startsWith('option name ModularEval ') || l === 'uciok');
if (option !== 'option name ModularEval type check default false')
  throw new Error('unexpected ModularEval declaration: ' + option);
await engine.waitFor(l => l === 'uciok');
engine.send('isready');
await engine.waitFor(l => l === 'readyok');

// Check the public White-perspective heuristic against displayed centipawns.
// This tests units and rounding, not calibration.
for (const position of ['startpos', 'startpos moves e2e4', 'startpos moves f2f3 e7e5']) {
  engine.send('position ' + position);
  engine.send('eval');
  const score = await engine.waitFor(l => l.startsWith('Evaluation: '));
  const cp = Number(score.split(/\s+/)[1]);
  const line = await engine.waitFor(l => l.startsWith('WDL (White): '));
  const match = /^WDL \(White\): win (\S+) draw (\S+) loss (\S+) \(heuristic estimate\)$/.exec(line);
  if (!match || !Number.isFinite(cp)) throw new Error('invalid eval output ' + score + ' ' + line);
  const win = 1 / (1 + 3 * Math.exp(-cp / 300));
  const loss = 1 / (1 + 3 * Math.exp(cp / 300));
  const expected = [win, 1 - win - loss, loss];
  if (!expected.every((p, i) => Math.abs(p - Number(match[i + 1])) <= 1e-6))
    throw new Error('WDL disagrees with displayed centipawns: ' + score + ' ' + line);
}

const cases = [
  ['startpos', 5],
  ['startpos moves e2e4', 5],
  ['startpos', 5, 120],
  ['fen r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 4],
  ['fen 8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 5],
];

function digest(r) {
  const score = r.info ? (r.info.match(/score (\S+ -?\d+)/) || [])[1] : null;
  const nodes = r.info ? (r.info.match(/ nodes (\d+)/) || [])[1] : null;
  if (!score || !(Number(nodes) > 0)) throw new Error('missing search result: ' + r.info);
  return { bestmove: r.bestmove, score, nodes };
}

let checked = 0;
for (const [cmd, depth, contempt = 0] of cases) {
  engine.send('setoption name Contempt value ' + contempt);
  engine.send('ucinewgame');
  engine.send('isready');
  await engine.waitFor(l => l === 'readyok');
  const base = digest(await engine.search(cmd, depth));

  engine.send('setoption name ModularEval value true');
  engine.send('ucinewgame');
  engine.send('isready');
  await engine.waitFor(l => l === 'readyok');
  const mod = digest(await engine.search(cmd, depth));

  engine.send('setoption name ModularEval value false');

  if (base.bestmove !== mod.bestmove || base.score !== mod.score || base.nodes !== mod.nodes) {
    throw new Error('mismatch for ' + cmd + '\n' + JSON.stringify(base) + '\n' + JSON.stringify(mod));
  }
  console.log(`${cmd.slice(0, 40)} depth ${depth} contempt ${contempt}: ${mod.bestmove} score ${mod.score} nodes ${mod.nodes} (same)`);
  checked++;
}

engine.send('quit');
await new Promise(r => engine.child.on('close', r));
console.log(`modular_eval_gate: ${checked} cases OK`);
