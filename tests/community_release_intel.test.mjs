import test from 'node:test';
import assert from 'node:assert/strict';
import { TokenAuth, ResearchStore } from '../tools/community.mjs';
import { manifest, signManifest, verifyManifest, Rollout } from '../tools/release.mjs';
import { BayesianDetector, errorRecord, mineMicroErrors, summarizeErrors } from '../tools/engine_intel.mjs';
import { EngineProfileStore, adaptationSummary } from '../tools/engine_adapt.mjs';

test('M13: hashed tokens and shared research status ladder', () => {
  const auth = new TokenAuth();
  const token = auth.issue('alice', 'contributor');
  assert.deepEqual(auth.verify(token), { name: 'alice', role: 'contributor' });
  assert.equal(auth.verify('nope'), null);
  assert.ok([...auth.tokens.keys()].every(k => k.length === 64 && k !== token));

  const store = new ResearchStore();
  const id = store.add({ title: 'weakness X', status: 'suspected', evidence: 'ev' });
  assert.equal(store.records.get(id).status, 'suspected');
  store.transition(id, 'validated', 'reproduced');
  assert.equal(store.list('validated').length, 1);
  assert.equal(store.records.get(id).history.length, 2);
  assert.throws(() => store.add({ title: 'x', status: 'definitely' }));
  assert.equal(store.summary().total, 1);
});

test('M14: manifest signing/verification and staged rollout with rollback', () => {
  const m = manifest('0.2.0', 'abc123', [{ name: 'Tritium.exe', sha256: 'aa' }]);
  const s = signManifest(m, 'secret');
  assert.equal(verifyManifest(s, 'secret'), true);
  assert.equal(verifyManifest(s, 'other'), false);
  assert.equal(verifyManifest({ ...s, version: '9.9.9' }, 'secret'), false);

  const r = new Rollout('0.2.0');
  assert.equal(r.state, 'staging');
  assert.equal(r.promote(), 'canary');
  assert.equal(r.promote(), 'stable');
  r.rollback();
  assert.equal(r.state, 'rolled-back');
  assert.throws(() => r.promote());
});

test('M15: Bayesian detection posterior and micro-error mining', () => {
  const d = new BayesianDetector(0.5);
  assert.ok(Math.abs(d.observeLikelihoodRatio(3) - 0.75) < 1e-12);
  assert.ok(Math.abs(d.observeLikelihoodRatio(1 / 3) - 0.5) < 1e-12);
  assert.throws(() => d.observeLikelihoodRatio(0));

  const r = errorRecord({ engineId: 'E', fen: 'f', move: 'e2e4', evalLossCp: 25 });
  assert.equal(r.engineId, 'E');
  assert.throws(() => errorRecord({ engineId: 'E' }));
  const recs = [
    errorRecord({ engineId: 'E', fen: 'f1', move: 'a', evalLossCp: 25 }),
    errorRecord({ engineId: 'E', fen: 'f2', move: 'b', evalLossCp: 5 }),
    errorRecord({ engineId: 'E', fen: 'f3', move: 'c', evalLossCp: 40 }),
  ];
  assert.deepEqual(mineMicroErrors(recs).map(x => x.evalLossCp), [25, 40]);
  assert.equal(summarizeErrors(recs).E.count, 3);
});

test('M16: engine profiles are version-keyed and adaptation summary is descriptive', () => {
  const store = new EngineProfileStore();
  store.record(errorRecord({ engineId: 'Stockfish', engineVersion: '16', fen: 'f1', move: 'a', evalLossCp: 20, config: '10s' }));
  store.record(errorRecord({ engineId: 'Stockfish', engineVersion: '16', fen: 'f1', move: 'b', evalLossCp: 40, config: '10s' }));
  store.record(errorRecord({ engineId: 'Stockfish', engineVersion: '17', fen: 'f2', move: 'c', evalLossCp: 15, config: '10s' }));
  assert.equal(store.list().length, 2);
  assert.equal(store.get('Stockfish', '16', '10s').errors.length, 2);
  const s = adaptationSummary(store.get('Stockfish', '16', '10s'));
  assert.equal(s.errorCount, 2);
  assert.equal(s.hotPositions[0].fen, 'f1');
  assert.equal(s.hotPositions[0].avgLossCp, 30);
});
