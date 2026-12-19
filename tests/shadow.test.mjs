import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

function run(input, confirmed = true, expected = 0) {
  const exe = process.platform === 'win32' ? './shadow_lab.exe' : './shadow_lab';
  const result = spawnSync(exe, confirmed ? ['--confirmed'] : [], {
    input, encoding: 'utf8', timeout: 15000
  });
  assert.equal(result.status, expected, result.error?.message || result.stderr || result.stdout);
  return result.stdout;
}

const baseline = run('query\n');
assert.match(baseline, /status=sparse changed=0 lines=4/);
const lines = output => [...output.matchAll(/^info depth 6 multipv (\d+) score cp (-?\d+) nodes (\d+).* pv (\w+)/gm)]
  .map(m => m.slice(1));
const roots = lines(baseline);
assert.equal(roots.length, 4);
const best = roots[0][3], other = roots[1][3];
const games = Array.from({length: 40}, (_, i) =>
  'game a' + i + ' b -1 ' + best + '\ngame b' + i + ' b 1 ' + other + '\n').join('');
for (const confirmed of [true, false]) {
  const output = run(games + 'query\n', confirmed);
  assert.deepEqual(lines(output), roots);
  assert.deepEqual(output.match(/^bestmove .+$/gm), ['bestmove ' + best]);
  assert.match(output, confirmed ? /status=shadow changed=1/ : /status=identity changed=0/);
}
assert.match(run('query e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1\n'), /lines=4/);
for (const bad of ['game x w 1 e2e4\ngame x w 0 d2d4\nquery', 'query e2e5',
                   'query f2f3 e7e5 g2g4 d8h4', 'query\nquery', 'game x w 2 e2e4\nquery'])
  assert.doesNotMatch(run(bad, true, 2), /bestmove/);
console.log('Offline shadow regression passed');
