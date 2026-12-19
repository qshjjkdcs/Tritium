import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';

async function startServer(env) {
  const server = spawn(process.execPath, ['gui/server.mjs', '--port', '0'],
    { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, ...env } });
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
  const post = (p, b = {}) => fetch(url + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })
    .then(async r => ({ status: r.status, body: await r.json() }));
  return { server, url, post };
}

test('GUI donation API: consent default off, explicit opt-in, withdraw drops queue', async () => {
  const tmp = path.join(os.tmpdir(), 'tritium_donations_' + Date.now() + '_a.jsonl');
  const { server, url, post } = await startServer({ TRITIUM_DONATIONS_FILE: tmp });
  try {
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

test('GUI donation queue persists across a server restart', async () => {
  const tmp = path.join(os.tmpdir(), 'tritium_donations_' + Date.now() + '_b.jsonl');
  const first = await startServer({ TRITIUM_DONATIONS_FILE: tmp });
  try {
    await first.post('/api/donate/consent', { consent: true });
    const r = await first.post('/api/donate/game', { pgn: '[Event "t"] 1. e4 e5 *' });
    assert.equal(r.body.queued, 1);
  } finally { first.server.kill(); }
  await new Promise(r => setTimeout(r, 100));
  const second = await startServer({ TRITIUM_DONATIONS_FILE: tmp });
  try {
    const s = await fetch(second.url + '/api/donate/status').then(x => x.json());
    assert.equal(s.queued, 1); // loaded from disk
    assert.equal(s.consent, false); // consent is never assumed after restart
  } finally { second.server.kill(); }
});
