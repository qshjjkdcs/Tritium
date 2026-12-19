import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { positionCommand } from '../gui/position.mjs';
import { Chess } from '../tools/node_modules/chess.js/dist/cjs/chess.js';

test('GUI replay uses the loaded board and preserves move history', () => {
  const root = '4k3/8/8/8/8/8/8/4K2R b - - 7 9';
  const game = new Chess(root);
  assert.equal(positionCommand(game), 'position fen ' + root);
  game.move('e8d7');
  game.move('h1h7');
  assert.equal(positionCommand(game), 'position fen ' + root + ' moves e8d7 h1h7');
  game.reset();
  assert.equal(positionCommand(game), 'position fen ' + new Chess().fen());
});

test('GUI server serves pages and drives the engine', async () => {
  const server = spawn(process.execPath, ['gui/server.mjs', '--port', '0'], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  let url = null;
  await new Promise((resolve, reject) => {
    server.stdout.setEncoding('utf8');
    let buf = '';
    const timer = setTimeout(() => reject(new Error('server did not start')), 15000);
    server.stdout.on('data', d => {
      buf += d;
      const m = buf.match(/Tritium GUI: (http:\/\/127\.0\.0\.1:\d+)/);
      if (m && !url) { url = m[1]; clearTimeout(timer); resolve(); }
    });
  });
  try {
    const status = await fetch(url + '/api/status').then(r => r.json());
    assert.equal(status.running, false);
    assert.equal(status.exists, true);

    const page = await fetch(url + '/');
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Tritium GUI/);
    assert.equal((await fetch(url + '/app.js')).status, 200);
    assert.equal((await fetch(url + '/style.css')).status, 200);
    assert.equal((await fetch(url + '/vendor/chess.js')).status, 200);

    assert.equal((await fetch(url + '/position.mjs')).status, 200);
    const start = await fetch(url + '/api/engine/start', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    }).then(r => r.json());
    assert.equal(start.ok, true);
    assert.ok(start.options.length > 0);
    assert.match(start.name, /Tritium/);

    const go = await fetch(url + '/api/engine/go', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ position: 'position startpos', depth: 3 }),
    }).then(r => r.json());
    assert.match(go.bestmove, /^[a-h][1-8][a-h][1-8][qrbn]?$/);
    assert.match(go.info, /score cp /);

    // The last valid board remains in the engine after FEN rejection.
    // Never return that board's move as the answer to a different request.
    const query = async (position, depth) => {
      const response = await fetch(url + '/api/engine/go', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ position, depth }),
        signal: AbortSignal.timeout(5000),
      });
      return { status: response.status, body: await response.json() };
    };
    for (const [position, depth] of [
      ['position fen 8/8/8/8/8/8/8/8 w - - 0 1', 2],
      ['position startpos', -1],
      ['position startpos', 0],
      ['position startpos', 999],
      ['position', 2],
    ]) {
      const rejected = await query(position, depth);
      assert.equal(rejected.status, 400);
      assert.match(rejected.body.error, /invalid/);
      assert.equal(rejected.body.bestmove, undefined);
    }
    const recovered = await query('position fen 7k/6Q1/6K1/8/8/8/8/8 b - - 0 1', 2);
    assert.equal(recovered.status, 200);
    assert.equal(recovered.body.bestmove, '0000');

    // Either request can arrive first. Only its owner should get a move.
    const searches = [query('position startpos', 40), query('position startpos', 40)];
    const busy = await Promise.race(searches);
    assert.equal(busy.status, 409);
    await fetch(url + '/api/engine/stop', { method: 'POST' });
    const replies = await Promise.all(searches);
    assert.deepEqual(replies.map(r => r.status).sort(), [200, 409]);
    assert.match(replies.find(r => r.status === 200).body.bestmove, /^[a-h][1-8][a-h][1-8]$/);

    const opt = await fetch(url + '/api/engine/option', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Threads', value: '1' }),
    }).then(r => r.json());
    assert.equal(opt.ok, true);

    await fetch(url + '/api/engine/quit', { method: 'POST' });
  } finally {
    server.kill();
  }
});
