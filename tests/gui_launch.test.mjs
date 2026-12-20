import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const exe = process.platform === 'win32'
  ? join(process.cwd(), 'Tritium.exe')
  : join(process.cwd(), 'Tritium');

test('Tritium.exe --gui starts the GUI server and opens the page', { skip: process.platform !== 'win32' || !existsSync(exe) }, async () => {
  const child = spawn(exe, ['--gui'], {
    env: { ...process.env, TRITIUM_GUI_OPEN: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let url = null;
  try {
    await new Promise((resolve, reject) => {
      child.stdout.setEncoding('utf8');
      let buf = '';
      const timer = setTimeout(() => reject(new Error('GUI did not start: ' + buf)), 20000);
      child.stdout.on('data', d => {
        buf += d;
        const m = buf.match(/Tritium GUI: (http:\/\/127\.0\.0\.1:\d+)/);
        if (m && !url) { url = m[1]; clearTimeout(timer); resolve(); }
      });
      child.once('exit', code => reject(new Error('exited early: ' + code + ' ' + buf)));
    });
    const page = await fetch(url + '/');
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Tritium GUI/);
    const status = await fetch(url + '/api/status').then(r => r.json());
    assert.equal(status.exists, true);
  } finally {
    // The engine waits on its node child: kill the whole Windows process tree.
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill();
  }
});

test('piped stdin still speaks UCI (not the GUI)', { skip: process.platform !== 'win32' || !existsSync(exe) }, async () => {
  const child = spawn(exe, [], { stdio: ['pipe', 'pipe', 'ignore'] });
  let out = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', d => { out += d; });
  child.stdin.write('uci\nquit\n');
  const code = await new Promise(resolve => child.on('exit', resolve));
  assert.equal(code, 0);
  assert.match(out, /^id name Tritium/m);
  assert.match(out, /uciok/);
  assert.doesNotMatch(out, /Tritium GUI/);
});
