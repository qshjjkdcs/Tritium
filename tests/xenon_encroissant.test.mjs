// Reproduce En Croissant 0.16.2 BoardGame.toPlayerConfig and the game.rs
// startup sequence over pipes. No application or real plugin files are used.
// TRITIUM_TEST_EXE selects the build. XENON_LONG_CLOCK=1 adds the 3+2 preset.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

const { Chess } = createRequire(new URL('../tools/package.json', import.meta.url))('chess.js');
const exe = resolve(process.env.TRITIUM_TEST_EXE || 'Tritium.exe');
const modes = ['Normal', 'Boost', 'Maximum'];
const longClock = process.env.XENON_LONG_CLOCK === '1';

function gameOptions(saved) {
  const settings = [{ name: 'MultiPV', value: '1' }, { name: 'Threads', value: '1' },
    { name: 'Hash', value: '64' }];
  if (saved !== undefined) settings.push({ name: 'Xenon Mode', value: saved });
  return settings.filter(s => s.name !== 'MultiPV').map(s =>
    ({ name: s.name, value: s.value?.toString() ?? '' }));
}

test('game settings serialize null to empty and omit a removed override', () => {
  assert.deepEqual(gameOptions(null), [
    { name: 'Threads', value: '1' }, { name: 'Hash', value: '64' },
    { name: 'Xenon Mode', value: '' }
  ]);
  assert.equal(gameOptions(undefined).length, 2);
});

async function play(dir, persisted, saved, black, slow) {
  writeFileSync(join(dir, 'tritium-settings.txt'),
    'elo=2800\nhash=64\nthreads=1\nmultipv=1\nhumanlike=false\nxenonmode=' + persisted + '\n');
  const child = spawn(join(dir, 'Tritium.exe'), [], { cwd: dir, windowsHide: true,
    env: { ...process.env, TRITIUM_PLUGIN_STATE_DIR: dir, TRITIUM_FUSION_WORKER: '0' } });
  const closed = once(child, 'close');
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let stderr = '', command = '', timedOut = false;
  child.stderr.setEncoding('utf8').on('data', s => { stderr = (stderr + s).slice(-1000); });
  child.stdin.on('error', err => { stderr += err.message; });
  const send = cmd => { command = cmd; child.stdin.write(cmd + '\n'); };
  async function until(prefix, ms = 10000) {
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, ms);
    const received = [];
    try {
      for (;;) {
        const { value, done } = await lines.next();
        assert.ok(!done, (timedOut ? 'timeout' : 'EOF') + ' after ' + command + ': ' + stderr);
        assert.doesNotMatch(value, /invalid (search limit|depth)|No such option: Xenon Mode/i);
        if (value.startsWith(prefix)) return { line: value, received };
        assert.doesNotMatch(value, /^bestmove\b/, 'unexpected duplicate bestmove');
        received.push(value);
      }
    } finally { clearTimeout(timer); }
  }
  try {
    send('uci');
    const { received } = await until('uciok');
    assert.deepEqual(received.filter(s => s.startsWith('option name Xenon Mode ')),
      ['option name Xenon Mode type combo default ' + persisted + ' var Normal var Boost var Maximum']);
    send('isready');
    await until('readyok');
    for (const opt of gameOptions(saved)) send('setoption name ' + opt.name + ' value ' + opt.value);
    send('setoption name UCI_Chess960 value false');
    // The game loop issues no second isready or ucinewgame here.
    const board = new Chess();
    const initial = board.fen();
    const moves = [];
    const push = move => {
      const made = board.move(move); // chess.js rejects illegal or wrong-side moves
      moves.push(made.from + made.to + (made.promotion || ''));
    };
    if (black) push('e4');
    const controls = ['wtime 2000 btime 2000 winc 100 binc 100', 'movetime 50',
      'depth 6', 'nodes 3000', black ? 'wtime 4294967295 btime 850 winc 0 binc 0'
                                    : 'wtime 850 btime 4294967295 winc 0 binc 0',
      'wtime 8 btime 8 winc 0 binc 0'];
    if (slow) controls.unshift('wtime 180000 btime 180000 winc 2000 binc 2000');
    for (const [i, control] of controls.entries()) {
      if (i) push(board.moves()[0]);
      assert.equal(board.turn(), black ? 'b' : 'w');
      send('position fen ' + initial + (moves.length ? ' moves ' + moves.join(' ') : ''));
      const start = performance.now();
      send('go ' + control);
      const { line } = await until('bestmove ', slow && !i ? 60000 : 5000);
      const elapsed = performance.now() - start;
      if (slow && !i) console.log('3+2 first move', persisted, Math.round(elapsed), 'ms');
      assert.match(line, /^bestmove [a-h][1-8][a-h][1-8][qrbn]?(?: ponder [a-h][1-8][a-h][1-8][qrbn]?)?$/);
      const uci = line.split(' ')[1];
      push({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    }
    send('isready');
    await until('readyok');
    send('quit');
    const timer = setTimeout(() => child.kill(), 5000);
    try { assert.deepEqual(await closed, [0, null], stderr); }
    finally { clearTimeout(timer); }
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await closed;
  }
}

for (const attached of [false, true]) {
  for (const mode of modes) {
    test((attached ? 'attached ' : 'detached ') + mode + ' game replay',
      { skip: process.platform !== 'win32' }, async t => {
        const dir = mkdtempSync(join(tmpdir(), 'tritium ec game '));
        t.after(() => rmSync(dir, { recursive: true, force: true }));
        copyFileSync(exe, join(dir, 'Tritium.exe'));
        writeFileSync(join(dir, 'tritium-plugin-xenon.txt'), attached ? 'attached' : 'detached');
        await play(dir, mode, null, false, longClock);
        await play(dir, mode, undefined, true, false);
        await play(dir, mode === 'Normal' ? 'Maximum' : 'Normal', mode, true, false);
        await play(dir, mode, 'null', false, false);
      });
  }
}
