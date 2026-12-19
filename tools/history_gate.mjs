// Reversible-history and clock boundary checks, also run under ASan/UBSan.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';

const child = spawn(process.argv[2] || './Tritium', [], { stdio: ['pipe', 'pipe', 'inherit'] });
const closed = once(child, 'close');
const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
const timeout = setTimeout(() => child.kill(), 30000);

async function read(pattern) {
  for (;;) {
    const { value, done } = await lines.next();
    assert(!done, 'unexpected EOF');
    if (pattern.test(value)) return value;
  }
}

try {
  const fen = 'position fen 4k3/8/8/8/8/8/8/4K2R w - - ';
  for (const clocks of ['9999999999999999 1', '0 2147483647', '2147483647 1']) {
    child.stdin.write(fen + clocks + '\nisready\n');
    assert.equal(await read(/^(info string invalid fen|readyok)$/), 'info string invalid fen');
    await read(/^readyok$/);
  }
  // Analysis clients can replay beyond a claimable draw. Keep the current
  // board and protect the stack space needed for the next search.
  for (const position of [fen + '119 61', fen + '120 61', fen + '150 76',
       'position startpos moves ' + 'g1f3 g8f6 f3g1 f6g8 '.repeat(64), 'position startpos']) {
    child.stdin.write(position + '\ngo depth 3\n');
    assert.match(await read(/^(bestmove |info string invalid fen)/), /^bestmove [a-h][1-8][a-h][1-8]$/);
  }
  child.stdin.end('quit\n');
  assert.deepEqual(await closed, [0, null]);
  console.log('history gate passed');
} finally {
  clearTimeout(timeout);
  if (child.exitCode === null) child.kill();
}
