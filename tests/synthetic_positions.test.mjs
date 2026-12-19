import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../tools/node_modules/chess.js/dist/esm/chess.js';
import { generateRandomPositions, teacherCandidates } from '../tools/synthetic_positions.mjs';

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

test('reserved positions ignore clocks and random moves never become labels', () => {
  const opts = {seed:7,maxPlies:8,reservedFens:[new Chess().fen().replace('0 1','6 4')]};
  const a = teacherCandidates(4,opts);
  assert.deepEqual(a,teacherCandidates(4,opts));
  assert.equal(a.manifest.rejected.reserved,4);
  assert.ok(a.candidates.length > 0);
  assert.ok(a.candidates.every(r=>r.ply > 0 && !('uci' in r)));
  const m = a.manifest;
  assert.equal(m.proposed,m.accepted + Object.values(m.rejected).reduce((a,b)=>a+b));
});

test('phase rejection is reproducible and repeated openings get a single draw', () => {
  const opts = {reservedFens:[],maxPlies:1};
  const full = teacherCandidates(7,opts);
  assert.equal(full.manifest.accepted,1);
  assert.equal(full.manifest.rejected.duplicate,6);
  const none = teacherCandidates(7,{...opts,rates:{opening:0}});
  assert.equal(none.manifest.rejected.sampledOut,1);
  assert.equal(none.manifest.accepted,0);
  const half = {...opts,maxPlies:12,rates:{opening:0.5}};
  const a = teacherCandidates(5,half);
  assert.deepEqual(a,teacherCandidates(5,half));
  assert.ok(a.manifest.accepted && a.manifest.rejected.sampledOut);
});

test('reject missing exclusions, invalid generation budgets and invalid phase rates', () => {
  assert.throws(()=>teacherCandidates(1));
  for (const patch of [{reservedFens:['bad']},{seed:0},{maxPlies:Infinity},
    {rates:{opening:NaN}},{rates:{other:1}},{samplerSeed:-1}])
    assert.throws(()=>teacherCandidates(1,{reservedFens:[],...patch}));
  assert.throws(()=>generateRandomPositions(Infinity));
});
