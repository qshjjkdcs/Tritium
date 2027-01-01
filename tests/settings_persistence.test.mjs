import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, copyFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const exe = join(process.cwd(), 'Tritium.exe');

test('tritium-settings.txt values become the UCI option defaults', { skip: process.platform !== 'win32' || !existsSync(exe) }, t => {
  const dir = mkdtempSync(join(tmpdir(), 'tritium-settings-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'tritium-settings.txt');
  const isolated = join(dir, 'Tritium.exe');
  copyFileSync(exe, isolated);
  writeFileSync(file, 'elo=1234\nhash=32\nthreads=2\nmultipv=3\nhumanlike=true\n');
  const r = spawnSync(isolated, [], { env: { ...process.env, TRITIUM_FUSION_WORKER: '0' }, input: 'uci\nquit\n', encoding: 'utf8', timeout: 30000 });
  assert.match(r.stdout, /option name Elo type spin default 1234 min 800 max 2800/);
  assert.match(r.stdout, /option name Hash type spin default 32 min 1 max 33554432/);
  assert.match(r.stdout, /option name Threads type spin default 2 min 1 max 1024/);
  assert.match(r.stdout, /option name MultiPV type spin default 3 min 1 max 224/);
  assert.match(r.stdout, /option name HumanLike type check default true/);
});
