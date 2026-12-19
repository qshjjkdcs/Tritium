import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { Chess } from '../tools/node_modules/chess.js/dist/esm/chess.js';

function spawnEngine() {
  const p = spawn(process.execPath, ['baseline200/tritium200.mjs'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = [];
  let buf = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', d => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { lines.push(buf.slice(0, i).trim()); buf = buf.slice(i + 1); }
  });
  let cursor = 0;
  const send = s => p.stdin.write(s + '\n');
  // Consumes lines in order: each call only looks at lines not yet consumed.
  const waitFor = (pred, timeout = 5000) => new Promise((resolve, reject) => {
    const t0 = Date.now();
    const tick = () => {
      while (cursor < lines.length) {
        const l = lines[cursor++];
        if (pred(l)) return resolve(l);
      }
      if (Date.now() - t0 > timeout) return reject(new Error('timeout waiting for engine output'));
      setTimeout(tick, 10);
    };
    tick();
  });
  return { p, lines, send, waitFor };
}

test('Tritium 200 baseline: UCI handshake and legal moves', async () => {
  const e = spawnEngine();
  try {
    e.send('uci');
    assert.equal(await e.waitFor(l => l === 'uciok'), 'uciok');
    assert.ok(e.lines.some(l => l.startsWith('id name Tritium 200')));
    e.send('isready');
    assert.equal(await e.waitFor(l => l === 'readyok'), 'readyok');

    const cases = [
      { startpos: true, moves: [], fen: null },
      { startpos: true, moves: ['e2e4', 'e7e5', 'g1f3'], fen: null },
      { startpos: false, moves: [], fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1' },
      { startpos: false, moves: [], fen: '8/P7/8/8/8/8/k7/7K w - - 0 1' },
    ];
    for (const c of cases) {
      const chess = c.startpos ? new Chess() : new Chess(c.fen);
      for (const m of c.moves) chess.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
      e.send(c.fen ? `position fen ${c.fen}` : `position startpos${c.moves.length ? ' moves ' + c.moves.join(' ') : ''}`);
      e.send('go movetime 30');
      const bm = await e.waitFor(l => l.startsWith('bestmove '));
      const uci = bm.split(' ')[1];
      const legal = chess.moves({ verbose: true }).map(m => m.lan || m.from + m.to + (m.promotion || ''));
      assert.ok(legal.includes(uci), `illegal move ${uci} for ${c.fen || 'startpos'}`);
    }

    // Terminal position: checkmate -> bestmove 0000.
    e.send('position fen 7k/6Q1/6K1/8/8/8/8/8 b - - 0 1');
    e.send('go movetime 30');
    assert.equal(await e.waitFor(l => l.startsWith('bestmove ')), 'bestmove 0000');

    e.send('quit');
    await new Promise(res => e.p.on('exit', res));
  } finally {
    try { e.p.kill(); } catch {}
  }
});
