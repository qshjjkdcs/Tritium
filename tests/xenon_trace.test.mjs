// Regression: Xenon Trace is off by default and emits parseable decisions at
// the depth-4+ time checks only when enabled.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { UciEngine } from '../tools/uci_match.mjs';

const exe = resolve(process.argv[2] || 'Tritium.exe');

async function timedGo({ mode, trace }) {
  const lines = [];
  const options = { 'Xenon Mode': mode };
  if (trace) options['Xenon Trace'] = 'true';
  const engine = new UciEngine(exe, { options, onLine: line => lines.push(line) });
  try {
    await engine.init();
    await engine.newGame();
    engine.send('position startpos');
    engine.send('go wtime 1000 btime 1000 winc 0 binc 0');
    await engine.waitFor(l => l.startsWith('bestmove '), 30000);
    return lines.join('\n');
  } finally {
    engine.quit();
  }
}

test('Xenon Trace is silent by default', async () => {
  const out = await timedGo({ mode: 'Boost', trace: false });
  assert.match(out, /^bestmove /m);
  assert.doesNotMatch(out, /info string xenon decision/);
});

test('Xenon Trace emits parseable decisions at depth >= 4', async () => {
  const out = await timedGo({ mode: 'Boost', trace: true });
  const lines = out.split(/\r?\n/).filter(l => l.startsWith('info string xenon decision '));
  assert.ok(lines.length > 0, 'expected at least one trace line');
  for (const line of lines) {
    const m = line.match(/^info string xenon decision depth=(\d+) score_cp=(-?\d+) stability=(\d+) swing_cp=(\d+) boost=([01]) reason=(swing|close|none) elapsed_ms=(\d+) base_ms=(\d+\.\d{2}) threshold_ms=(\d+\.\d{2}) max_ms=(\d+) mode=(Boost|Maximum)$/);
    assert.ok(m, 'unexpected trace format: ' + line);
    assert.ok(Number(m[1]) >= 4);
    if (m[5] === '0') assert.equal(m[6], 'none');
    else assert.ok(m[6] === 'swing' || m[6] === 'close');
  }
});
