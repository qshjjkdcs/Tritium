import test from 'node:test';
import assert from 'node:assert/strict';
import { EngineProfileStore as Store } from '../tools/engine_adapt.mjs';
import { studySignal } from '../tools/engine_signal.mjs';

const config = { binary: 'a'.repeat(64), network: 'b'.repeat(64), threads: 1,
  hashMB: 64, clock: '10+0.1', tablebases: 'off', options: { Ponder: false } };
const target = { engineId: 'E', version: '2', config };
const source = { ...target, version: '1', config: { ...config, binary: 'c'.repeat(64) } };
const spec = { target, source, context: 'opening', verifier: 'f'.repeat(64),
  prior: 0.1, cutoff: 60, asOf: 100, maxAge: 100 };
function data(oldHits = 20, localHits = 10, laterHits = 18) {
  return Array.from({length: 60}, (_, i) => {
    const loss = i % 20 < [oldHits, localHits, laterHits][Math.floor(i / 20)] ? 25 : 0;
    return { engine: i < 20 ? source : target, context: spec.context, verifier: spec.verifier,
      game: 'g'+i, family: 'f'+i, at: 20+i, evalLossCp: loss, recheckCp: loss,
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', move: 'e2e4' };
  });
}
const study = observations => studySignal({ ...spec, observations });

test('profile keys preserve delimiters, types and nested config independent of key order', () => {
  assert.notEqual(Store.key('a|b','c'), Store.key('a','b|c'));
  assert.notEqual(Store.key('e','v',{threads:1}), Store.key('e','v',{threads:2}));
  assert.equal(Store.key('e','v',{a:1,b:{c:false}}), Store.key('e','v',{b:{c:false},a:1}));
  assert.throws(() => Store.key('e','v',{threads:NaN}));
  const s = new Store();
  const row = {engineId:'e', engineVersion:'v',config:{threads:1}};
  s.record(row);
  row.config.threads = 2;
  assert.equal(s.get('e','v',{threads:1}).errors[0].config.threads,1);
});

test('historical support never counts as target evidence', () => {
  const r = study(data());
  assert.equal(r.status, 'transfer-hypothesis');
  assert.equal(r.train, 20);
  assert.equal(r.hits, 10);
  assert.equal(r.heldOut, 20);
  assert.equal(r.investigate, true);
  assert.equal(r.live, false);
  assert.equal(study(data().filter((_,i) => i !== 20)).status, 'sparse');
  assert.equal(study(data(0,10,18)).status, 'local-hypothesis');
  const counter = study(data(20,10,0));
  assert.equal(counter.status, 'general');
  assert.equal(counter.transfer.p, r.transfer.p);
  assert.equal(counter.investigate, false);
});

test('disagreement, stale history and large losses never inflate hits', () => {
  const rows = data();
  rows[20].recheckCp = 9;
  rows[21].evalLossCp = rows[21].recheckCp = 51;
  const r = studySignal({...spec, observations:rows, maxAge:60});
  assert.equal(r.stale,20);
  assert.equal(r.transfer,null);
  assert.equal(r.disputed,1);
  assert.equal(r.hits,8);
  assert.equal(r.train,20);
});

test('reject leakage, mismatched identity, invalid moves and scores', () => {
  for (const patch of [{at:60},{game:'g40'},{family:'f50'},{move:'e2e5'},
    {engine:{...source,version:'3'}},{verifier:'x'},{recheckCp:NaN},{context:'other'}]) {
    const rows = data();
    Object.assign(rows[0],patch);
    assert.throws(() => study(rows));
  }
  assert.throws(() => studySignal({...spec,source:{...source,config:{...config,threads:2}},
    observations:[]}), /incompatible/);
});
