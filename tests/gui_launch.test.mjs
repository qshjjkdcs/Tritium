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
    let handle = '0';
    for (let i = 0; i < 30; i++) {
      await sleep(500);
      const r = spawnSync('powershell.exe', ['-NoProfile', '-Command',
        `(Get-Process -Id ${child.pid} -ErrorAction SilentlyContinue).MainWindowHandle`], { encoding: 'utf8' });
      handle = (r.stdout || '').trim() || '0';
      if (Number(handle) !== 0) break;
    }
    assert.ok(Number(handle) !== 0, 'native window handle was: ' + handle);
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
