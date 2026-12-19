import test from 'node:test';
import assert from 'node:assert/strict';
import { gamePhase, curriculumWeights } from '../tools/curriculum_weights.mjs';

const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const endgame = '8/8/8/8/8/8/4K3/4k3 w - - 0 1';

test('gamePhase: opening / middlegame / endgame by material', () => {
  assert.equal(gamePhase(start), 'opening');
  assert.equal(gamePhase(endgame), 'endgame');
  assert.equal(gamePhase('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 1'), 'opening');
});

test('curriculumWeights: focus boosts a phase, floor keeps uniform mixture', () => {
  const recs = [{ fen: start }, { fen: start }, { fen: endgame }, { fen: endgame }];
  const r = curriculumWeights(recs, { focus: { endgame: 2 }, floor: 0 });
  assert.ok(Math.abs(r.weights[2] / r.weights[0] - 2) < 1e-12);
  const u = curriculumWeights(recs, { floor: 1 });
  assert.ok(u.weights.every(w => Math.abs(w - 0.25) < 1e-12));
  const withFloor = curriculumWeights(recs, { focus: { endgame: 2 }, floor: 0.2 });
  assert.ok(withFloor.weights.every(w => w >= 0.2 / 4 - 1e-12));
  assert.equal(r.phaseCounts.opening, 2);
  assert.equal(r.phaseCounts.endgame, 2);
});

test('curriculum stays normalised for zero mass and overflowing totals', () => {
  const rows = [{ phase: 'opening' }, { phase: 'opening' }];
  for (const opening of [0, Number.MAX_VALUE])
    assert.deepEqual(curriculumWeights(rows, { focus: { opening } }).weights, [0.5, 0.5]);
  for (const opening of [NaN, Infinity, -1])
    assert.throws(() => curriculumWeights(rows, { focus: { opening } }), RangeError);
  assert.throws(() => curriculumWeights(rows, { floor: NaN }), RangeError);
});
