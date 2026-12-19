import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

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
