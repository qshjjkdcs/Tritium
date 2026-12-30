// Regression: the tournament compliance profile is off by default and gates
// Xenon modes and resource settings when enabled through UCI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const exe = resolve(process.argv[2] || 'Tritium.exe');

function run(commands) {
  const r = spawnSync(exe, [], { input: commands.join('\n') + '\n', encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, 0, r.stderr || 'engine exit');
  return r.stdout;
}

test('compliance is Off by default and selecting a mode is silent', () => {
  const out = run(['uci', 'setoption name Xenon Mode value Boost', 'quit']);
  assert.match(out, /option name Xenon Compliance type combo default Off var Off var Tournament/);
  assert.match(out, /option name Xenon Max Threads type spin default 1 min 1 max 1024/);
  assert.match(out, /option name Xenon Max Hash type spin default 64 min 1 max 33554432/);
  assert.doesNotMatch(out, /info string Xenon compliance/);
});

test('Tournament profile clamps resources and rejects unpermitted modes', () => {
  const out = run([
    'uci',
    'setoption name Threads value 8',
    'setoption name Hash value 256',
    'setoption name Xenon Mode value Boost',
    'setoption name Xenon Compliance value Tournament',
    'setoption name Threads value 8',
    'setoption name Hash value 256',
    'setoption name Xenon Mode value Boost',
    'setoption name Xenon Allow Boost value true',
    'setoption name Xenon Mode value Boost',
    'setoption name Xenon Mode value Maximum',
    'setoption name Xenon Allow Maximum value true',
    'setoption name Xenon Mode value Maximum',
    'setoption name Xenon Compliance value Off',
    'setoption name Threads value 8',
    'setoption name Hash value 256',
    'setoption name Xenon Mode value Boost',
    'quit',
  ]);
  const messages = out.match(/^info string Xenon compliance.*$/gm) || [];
  assert.deepEqual(messages, [
    'info string Xenon compliance: mode Boost not permitted; using Normal',
    'info string Xenon compliance: Threads clamped from 8 to 1',
    'info string Xenon compliance: Hash clamped from 256 to 64 MB',
    'info string Xenon compliance Tournament: threads<=1 hash<=64MB boost=no maximum=no',
    'info string Xenon compliance: Threads clamped from 8 to 1',
    'info string Xenon compliance: Hash clamped from 256 to 64 MB',
    'info string Xenon compliance: mode Boost not permitted; using Normal',
    'info string Xenon compliance Tournament: threads<=1 hash<=64MB boost=yes maximum=no',
    'info string Xenon compliance: mode Boost permitted',
    'info string Xenon compliance: mode Maximum not permitted; using Normal',
    'info string Xenon compliance Tournament: threads<=1 hash<=64MB boost=yes maximum=yes',
    'info string Xenon compliance: mode Maximum permitted',
    'info string Xenon compliance Off',
  ]);
});
