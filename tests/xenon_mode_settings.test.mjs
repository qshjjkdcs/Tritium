// Regression: persisted xenonmode=Boost must update the UCI Xenon Mode combo
// default/current (previously UCI still advertised default Normal).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, copyFileSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const exe = resolve(process.argv[2] || 'Tritium.exe');

function uciWithSettings(mode) {
  const dir = mkdtempSync(join(tmpdir(), 'tritium-xenon-mode-'));
  try {
    copyFileSync(exe, join(dir, 'Tritium.exe'));
    writeFileSync(join(dir, 'tritium-settings.txt'), `elo=2800\nhash=64\nthreads=1\nmultipv=1\nhumanlike=false\nxenonmode=${mode}\n`);
    const r = spawnSync(join(dir, 'Tritium.exe'), [], { input: 'uci\nquit\n', encoding: 'utf8', timeout: 30000 });
    assert.equal(r.status, 0, r.stderr || 'engine exit');
    return r.stdout;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('persisted Xenon mode updates UCI combo default/current (Boost)', () => {
  const out = uciWithSettings('Boost');
  assert.match(out, /option name Xenon Mode type combo default Boost var Normal var Boost var Maximum/);
});
test('persisted Xenon mode Maximum', () => {
  const out = uciWithSettings('Maximum');
  assert.match(out, /option name Xenon Mode type combo default Maximum var Normal var Boost var Maximum/);
});
test('default stays Normal without settings', () => {
  const r = spawnSync(exe, [], { input: 'uci\nquit\n', encoding: 'utf8', timeout: 30000 });
  assert.match(r.stdout, /option name Xenon Mode type combo default Normal var Normal var Boost var Maximum/);
});
