import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

test('GUI donation API: consent default off, explicit opt-in, withdraw drops queue', async () => {
  const server = spawn(process.execPath, ['gui/server.mjs', '--port', '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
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
    const post = (p, b = {}) => fetch(url + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })
      .then(async r => ({ status: r.status, body: await r.json() }));
    let r = await fetch(url + '/api/donate/status').then(x => x.json());
    assert.equal(r.consent, false);
    assert.equal(r.queued, 0);

    r = await post('/api/donate/game', { pgn: '[Event "t"] 1. e4 *' });
    assert.equal(r.status, 403); // no consent -> rejected
    r = await post('/api/donate/consent', { consent: 'yes' });
    assert.equal(r.status, 400);

    r = await post('/api/donate/consent', { consent: true });
    assert.equal(r.body.consent, true);
    r = await post('/api/donate/game', { pgn: '[Event "t"] 1. e4 *' });
    assert.equal(r.status, 200);
    assert.equal(r.body.queued, 1);

    r = await post('/api/donate/consent', { consent: false });
    assert.equal(r.body.queued, 0); // withdrawing consent drops queued games
    r = await post('/api/donate/game', { pgn: 'x' });
    assert.equal(r.status, 403);
  } finally {
    server.kill();
  }
});
