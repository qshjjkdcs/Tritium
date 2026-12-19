import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../tools/node_modules/chess.js/dist/esm/chess.js';
import { generateRandomPositions } from '../tools/synthetic_positions.mjs';

test('synthetic positions: deterministic with seed, legal moves', () => {
  const a = generateRandomPositions(2, { seed: 5, maxPlies: 20 });
  const b = generateRandomPositions(2, { seed: 5, maxPlies: 20 });
  assert.deepEqual(a, b);
  assert.ok(a.length > 10 && a.length <= 40);
  for (const rec of a) {
    const c = new Chess(rec.fen);
    const legal = c.moves({ verbose: true }).map(m => m.lan || m.from + m.to + (m.promotion || ''));
    assert.ok(legal.includes(rec.uci), 'illegal ' + rec.uci);
  }
  const c2 = generateRandomPositions(2, { seed: 6, maxPlies: 20 });
  assert.notDeepEqual(a, c2);
});
