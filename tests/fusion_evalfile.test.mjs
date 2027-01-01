// Runtime EvalFile: an external NNUE must actually drive search, and a failed
// load must leave the previous weights in place. Skips cleanly off Windows or
// when the engine/net artifacts are not built beside the repo root.
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UciEngine } from '../tools/uci_match.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const exe = join(root, 'Tritium.exe');
const net = join(root, 'net89perm.bin');
const canRun = process.platform === 'win32' && existsSync(exe) && existsSync(net);

async function fixedScore(engine, capture, fen = 'startpos moves e2e4 e7e5', depth = 7) {
  await engine.newGame();
  capture.length = 0;
  engine.send('position ' + fen); engine.send('go depth ' + depth);
  let score = null;
  await engine.waitFor(line => {
    const m = / score cp (-?\d+) /.exec(line + ' ');
    if (m) score = Number(m[1]);
    return line.startsWith('bestmove');
  }, 30000);
  return score;
}

async function staticEval(engine, capture, fen = 'startpos') {
  await engine.newGame();
  capture.length = 0;
  engine.send('position ' + fen); engine.send('eval');
  await engine.waitFor(line => line.startsWith('WDL (White)'), 10000);
  const line = capture.find(l => /^Evaluation: -?\d+/.test(l));
  assert.ok(line, 'eval command returned an Evaluation line');
  return Number(/^Evaluation: (-?\d+)/.exec(line)[1]);
}

test('EvalFile loads altered weights, changes search, and bad files keep previous weights', { skip: !canRun, timeout: 120000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-evalfile-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const copy = join(dir, 'copy with spaces.bin');
  copyFileSync(net, copy);
  const shifted = join(dir, 'shift.bin');
  const raw = Buffer.from(readFileSync(net));
  // L3B starts at byte 30905856 in the raw layout (the file has 32 bytes of
  // trailing padding). Raising every bucket bias by 0.05 adds 0.05*400 = 20
  // cp to any evaluation, proving runtime weights affect real search.
  for (let i = 30905856; i < 30905856 + 32; i += 4) raw.writeFloatLE(raw.readFloatLE(i) + 0.05, i);
  writeFileSync(shifted, raw);
  const bad = join(dir, 'bad.bin'); writeFileSync(bad, Buffer.alloc(10));

  const engine = new UciEngine(exe);
  const capture = [];
  const orig = engine._line.bind(engine);
  engine._line = line => { capture.push(line); orig(line); };
  t.after(() => { try { engine.quit(); } catch {} });
  await engine.init();
  capture.length = 0; engine.send('uci'); await engine.waitFor(l => l === 'uciok');
  assert.ok(capture.some(l => /^option name EvalFile type string/.test(l)), 'EvalFile option advertised');

  const baseScore = await fixedScore(engine, capture);
  assert.equal(typeof baseScore, 'number');
  const baseEval = await staticEval(engine, capture);

  engine.send('setoption name EvalFile value ' + copy); engine.send('isready'); await engine.waitFor(l => l === 'readyok');
  assert.ok(capture.some(l => l.startsWith('info string EvalFile loaded ')));
  const copyScore = await fixedScore(engine, capture);
  assert.equal(copyScore, baseScore, 'identical external net gives identical search score');
  assert.equal(await staticEval(engine, capture), baseEval);

  engine.send('setoption name EvalFile value ' + bad); engine.send('isready'); await engine.waitFor(l => l === 'readyok');
  assert.ok(capture.some(l => l.includes('EvalFile failed')));
  assert.ok(capture.some(l => l.includes('keeping previous NNUE weights')));
  const afterBad = await fixedScore(engine, capture);
  assert.equal(afterBad, baseScore, 'failed load leaves embedded weights active');
  assert.equal(await staticEval(engine, capture), baseEval);

  engine.send('setoption name EvalFile value ' + shifted); engine.send('isready'); await engine.waitFor(l => l === 'readyok');
  const shiftedScore = await fixedScore(engine, capture);
  assert.equal(typeof shiftedScore, 'number');
  assert.notEqual(shiftedScore, baseScore, 'runtime-loaded weights changed search output');
  const shiftedEval = await staticEval(engine, capture);
  assert.ok(shiftedEval > baseEval + 4, `+20cp raw bias should raise static eval: base=${baseEval} shifted=${shiftedEval}`);

  engine.send('setoption name EvalFile value ' + bad); engine.send('isready'); await engine.waitFor(l => l === 'readyok');
  const afterBad2 = await fixedScore(engine, capture);
  assert.equal(afterBad2, shiftedScore, 'failed reload keeps the previously loaded external net');
  assert.equal(await staticEval(engine, capture), shiftedEval);
});

test('readiness only accepts the requested EvalFile after an exact successful load', async () => {
  const file = resolve('fixture with spaces.bin');
  const loaded = 'info string EvalFile loaded ' + file;
  const failed = 'info string EvalFile failed: cannot open ' + file;
  const run = async (options, lines) => {
    const sent = [];
    const seen = [];
    const responses = ['uciok', ...lines, 'readyok'];
    await UciEngine.prototype.init.call({
      options,
      send: command => sent.push(command),
      async waitFor(predicate) {
        while (responses.length) {
          const line = responses.shift();
          if (predicate(line)) return line;
        }
        throw new Error('fixture omitted required response');
      },
    }, line => seen.push(line));
    return { sent, seen };
  };

  assert.deepEqual(await run({}, []), { sent: ['uci', 'isready'], seen: ['readyok'] });
  assert.deepEqual(await run({ EvalFile: file }, [loaded]), {
    sent: ['uci', 'setoption name EvalFile value ' + file, 'isready'],
    seen: [loaded, 'readyok'],
  });
  for (const lines of [[], [failed], [loaded + '.wrong'], [loaded, failed]]) {
    await assert.rejects(run({ EvalFile: file }, lines), /did not confirm requested EvalFile/);
  }
});
