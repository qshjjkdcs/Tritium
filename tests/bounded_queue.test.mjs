import test from 'node:test';
import assert from 'node:assert/strict';
import { BoundedQueue, runPool } from '../tools/bounded_queue.mjs';

test('bounded queue: backpressure, FIFO, close', async () => {
  const q = new BoundedQueue(2);
  await q.push('a'); await q.push('b');
  let third = false;
  const p3 = q.push('c').then(() => { third = true; });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(third, false);
  assert.equal(await q.shift(), 'a');
  await p3;
  assert.equal(third, true);
  assert.equal(await q.shift(), 'b');
  assert.equal(await q.shift(), 'c');
  const pending = q.shift();
  q.close();
  assert.equal(await pending, null);
  await assert.rejects(q.push('d'));
});

test('runPool limits concurrency and preserves order', async () => {
  let active = 0, maxActive = 0;
  const items = Array.from({ length: 10 }, (_, i) => i);
  const out = await runPool(items, async (x) => {
    active++; maxActive = Math.max(maxActive, active);
    await new Promise(r => setTimeout(r, 5));
    active--;
    return x * 2;
  }, 3);
  assert.deepEqual(out, items.map(x => x * 2));
  assert.ok(maxActive <= 3);
});
