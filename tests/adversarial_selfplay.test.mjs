import test from 'node:test';
import assert from 'node:assert/strict';
import { opponentScore, updateOpponentWeights, sampleOpponent } from '../tools/adversarial_selfplay.mjs';

test('adversarial self-play: weights favour opponents that trouble us', () => {
  const w = updateOpponentWeights({ a: 1, b: 1 }, { a: { wins: 9, losses: 1 }, b: { wins: 1, losses: 9 } }, { eta: 1 });
  assert.ok(Math.abs(w.a + w.b - 1) < 1e-12);
  assert.ok(w.b > w.a, 'harder opponent (b) should get more weight');
  assert.ok(opponentScore({ wins: 9, losses: 1 }) > 0.5);
  assert.equal(opponentScore({}), 0.5);
});

test('adversarial self-play: sampling only returns positive-weight ids', () => {
  const w = { a: 0.9, b: 0.1 };
  for (const r of [0, 0.5, 0.95, 0.999]) assert.ok(['a', 'b'].includes(sampleOpponent(w, () => r)));
  assert.equal(sampleOpponent({ a: 0, b: 1 }, () => 0), 'b');
  assert.throws(() => sampleOpponent({ a: 0 }));
  const unchanged = updateOpponentWeights({ a: 1 }, { a: { draws: 2 } }, { eta: 1 });
  assert.ok(Math.abs(unchanged.a - 1) < 1e-12);
});
