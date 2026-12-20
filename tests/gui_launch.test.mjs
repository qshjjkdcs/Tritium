import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const exe = process.platform === 'win32'
  ? join(process.cwd(), 'Tritium.exe')
  : join(process.cwd(), 'Tritium');
const sleep = ms => new Promise(r => setTimeout(r, ms));

test('Tritium.exe --gui opens the native desktop window', { skip: process.platform !== 'win32' || !existsSync(exe) }, async () => {
  const child = spawn(exe, ['--gui'], { env: { ...process.env, TRITIUM_GUI_OPEN: '0' }, stdio: 'ignore' });
  try {
    let title = '';
    for (let i = 0; i < 30 && !title; i++) {
      await sleep(500);
      const r = spawnSync('powershell.exe', ['-NoProfile', '-Command',
        `(Get-Process -Id ${child.pid} -ErrorAction SilentlyContinue).MainWindowTitle`], { encoding: 'utf8' });
      title = (r.stdout || '').trim();
    }
    assert.match(title, /Tritium\s*\|\s*Your move/, 'native window title was: ' + title);
  } finally {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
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

test('Tritium.exe --web-gui starts the Node GUI with the Deuterium sharing settings', { skip: process.platform !== 'win32' || !existsSync(exe) }, async () => {
  const child = spawn(exe, ['--web-gui'], {
    env: { ...process.env, TRITIUM_GUI_OPEN: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let url = null;
  try {
    await new Promise((resolve, reject) => {
      child.stdout.setEncoding('utf8');
      let buf = '';
      const timer = setTimeout(() => reject(new Error('web GUI did not start: ' + buf)), 20000);
      child.stdout.on('data', d => {
        buf += d;
        const m = buf.match(/Tritium GUI: (http:\/\/127\.0\.0\.1:\d+)/);
        if (m && !url) { url = m[1]; clearTimeout(timer); resolve(); }
      });
      child.once('exit', code => reject(new Error('exited early: ' + code + ' ' + buf)));
    });
    const plugins = await fetch(url + '/api/plugins').then(r => r.json());
    const d = plugins.find(p => p.id === 'deuterium');
    assert.ok(d && d.settings && d.settings.value === 'off');
    assert.deepEqual(d.settings.options.map(o => o.value), ['off', 'session', 'on']);
  } finally {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  }
});
