import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareTraining } from '../tools/selftrain_prepare.mjs';

test('selftrain prepare: WDL labels + curriculum-weighted samples', () => {
  const fenOpening = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const fenEnd = '8/8/4k3/8/8/4K3/4P3/8 w - - 0 1';
  const recs = [{ game: 0, side: 'w', fen: fenOpening }, { game: 0, side: 'w', fen: fenEnd }];
  const metas = [{ gameId: 0, result: '1-0' }];
  const r = prepareTraining(recs, metas, { focus: { endgame: 3 }, floor: 0.1 });
  assert.equal(r.examples.length, 2);
  assert.equal(r.examples[0].target, 1);
  assert.ok(r.examples[1].sampleWeight > r.examples[0].sampleWeight);
  const sum = r.examples.reduce((a, e) => a + e.sampleWeight, 0);
  assert.ok(Math.abs(sum - 2) < 1e-9);
  assert.equal(r.phaseCounts.endgame, 1);
  const psum = r.examples.reduce((a, e) => a + e.replayProbability, 0);
  assert.ok(Math.abs(psum - 1) < 1e-9);
  assert.ok(r.examples[1].replayProbability > r.examples[0].replayProbability);
});
