import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

test('GUI volunteer API: consent required, seed, start, complete, pause, stop', async () => {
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
    const post = (p, b = {}) => fetch(url + p, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b),
    }).then(async r => ({ status: r.status, body: await r.json() }));

    let r = await post('/api/volunteer/start', {});
    assert.equal(r.status, 400, 'consent is required');
    r = await post('/api/volunteer/seed', { count: 2 });
    assert.equal(r.body.ok, true);
    r = await post('/api/volunteer/start', { consent: true, cores: 1, percent: 100 });
    assert.equal(r.status, 200);
    assert.equal(r.body.running, true);
    assert.equal(r.body.budget.cores, 1);

    let s = null;
    for (let i = 0; i < 100; i++) {
      s = await fetch(url + '/api/volunteer/status').then(x => x.json());
      if (s.coordinator.done >= 2) break;
      await new Promise(res => setTimeout(res, 50));
    }
    assert.ok(s.coordinator.done >= 2, 'worker should complete the seeded tasks');
    assert.ok(s.stats.completed >= 2);

    r = await post('/api/volunteer/pause');
    assert.equal(r.body.paused, true);
    r = await post('/api/volunteer/stop');
    assert.equal(r.body.running, false);
  } finally {
    server.kill();
  }
});
