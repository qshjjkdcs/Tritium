import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareTraining, warmStartRecipe, nextLossWeights, INITIAL_LOSS_WEIGHTS, selectActiveLearning, auxiliaryTargets, multiFidelityPlan, pbtPopulation, opponentWeightsFromResults, distillationTargets } from '../tools/selftrain_prepare.mjs';

test('teacher distillation: attaches soft WDL targets from teacher cp', () => {
  const r = distillationTargets([{ target: 1 }, { target: 0.5 }], [0, 800]);
  assert.equal(r.length, 2);
  assert.equal(r[0].teacherWdl.length, 3);
  assert.ok(r[1].teacherWdl[0] > r[0].teacherWdl[0]);
});

test('adversarial opponent weights: harder opponent gets more weight', () => {
  const w = opponentWeightsFromResults({ a: { wins: 9, losses: 1 }, b: { wins: 1, losses: 9 } });
  assert.ok(Math.abs(w.a + w.b - 1) < 1e-12);
  assert.ok(w.b > w.a);
});

test('PBT seed: 4 positive learning-rate variants', () => {
  const p = pbtPopulation();
  assert.equal(p.length, 4);
  assert.ok(p.every(x => x.lr > 0 && x.warmupSteps === 100));
});

test('multi-fidelity plan: successive halving shrinks candidates, grows budget', () => {
  const p = multiFidelityPlan(12);
  assert.equal(p[0].candidates, 12);
  assert.equal(p[p.length - 1].candidates, 1);
  assert.ok(p[p.length - 1].budget > p[0].budget);
});

test('auxiliary targets: WDL vector, entropy, expected score from teacher cp', () => {
  const a = auxiliaryTargets(0);
  assert.equal(a.wdl.length, 3);
  assert.ok(a.entropy >= 0 && a.entropy <= 1);
  assert.ok(Math.abs(a.expected - (a.wdl[0] + 0.5 * a.wdl[1])) < 1e-12);
  const pos = auxiliaryTargets(800);
  assert.ok(pos.expected > a.expected);
});

test('active learning: draw (uncertain) example ranks first', () => {
  const ex = [{ target: 1, ply: 0, sampleWeight: 1 }, { target: 0.5, ply: 0, sampleWeight: 1 }, { target: 0, ply: 0, sampleWeight: 1 }];
  const r = selectActiveLearning(ex, 1, { exploreFraction: 0, rng: () => 0.5 });
  assert.equal(r.scores[0].i, 1);
  assert.ok(r.selected.length <= 1);
});

test('adaptive loss weights: lagging task gets more weight, total preserved', () => {
  const next = nextLossWeights({ ...INITIAL_LOSS_WEIGHTS }, { value: 1, policy: 2 });
  assert.ok(next.policy > next.value);
  assert.ok(Math.abs(next.value + next.policy - 2) < 1e-9);
});

test('warm-start LR recipe: warmup then cosine decay', () => {
  const r = warmStartRecipe({ totalSteps: 1000, baseLr: 1e-3, warmupSteps: 100 });
  const at = s => r.samples.find(x => x.step === s).lr;
  assert.ok(at(0) > 0 && at(0) < 1e-3);
  assert.ok(Math.abs(at(100) - 1e-3) < 1e-12);
  assert.ok(at(999) < 1e-3);
});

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
