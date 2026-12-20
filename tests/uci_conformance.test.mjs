import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const exe = process.platform === 'win32' ? join(process.cwd(), 'Tritium.exe') : join(process.cwd(), 'Tritium');

test('UCI conformance for GUI platforms', { skip: process.platform !== 'win32' || !existsSync(exe) }, () => {
  const r = spawnSync(process.execPath, ['tools/uci_conformance.mjs', exe], { encoding: 'utf8', timeout: 180000 });
  assert.equal(r.status, 0, (r.stdout || '') + (r.stderr || ''));
});
