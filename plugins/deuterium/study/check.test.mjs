import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from './analyze.mjs';
import { randomUUID } from 'node:crypto';

function simulated(group,n=10) {
  const test = count => Array.from({length:20},(_,i)=>Number(i<count));
  const began=[0,0,1,2,3,3,10].map(n=>n*86400000);
  return {version:1,id:randomUUID(),group,order:[0,1,2],began,ended:[...began],
    durationMs:[20,3,3,3,3,20,20].map(n=>Array(n).fill(3000)),
    scores:[test(10), ...Array.from({length:4},()=>[1,0,1]),test(12),test(n)]};
}

test('learner gain, no tiny or degenerate intervals and missing-score bounds',()=>{
  const a=simulated('adaptive',20), b=simulated('fixed');
  const paired=analyze([a,b]);
  assert.equal(paired.delayed.difference,0.5);
  assert.equal(paired.delayed.interval95,null);
  assert.equal(paired.immediate.difference,0);
  b.scores[6]=[]; b.durationMs[6]=[];
  const partial=analyze([a,b]);
  assert.deepEqual(partial.missingOutcomeBounds,[0,1]);
  assert.equal(partial.delayed.difference,null);
  assert.equal(analyze(Array.from({length:20},(_,i)=>simulated(i%2?'fixed':'adaptive'))).delayed.interval95,null);
});

test('reject duplicate, early, out of order, malformed and empty records',()=>{
  const a=simulated('adaptive');
  assert.throws(()=>analyze([a,a]));
  assert.throws(()=>analyze([]));
  a.began[6]--;
  assert.throws(()=>analyze([a]));
  a.began[6]++;
  a.scores[0]=[];
  assert.throws(()=>analyze([a]));
  a.scores[0]=[1,0,0,1,1,2];
  assert.throws(()=>analyze([a]));
});

test('clustered uncertainty is reproducible, late sessions separated',()=>{
  const rows=Array.from({length:40},(_,i)=>simulated(i%2?'fixed':'adaptive',i%7));
  rows[0].began[6]+=2*86400000;
  rows[0].ended[6]=rows[0].began[6];
  const report=analyze(rows);
  assert.deepEqual(report,analyze(rows));
  assert.equal(report.primaryAdaptive.signP,2/2**20);
  assert.equal(report.primaryAdaptive.positive,20);
  assert.deepEqual(report.meanItemSeconds,[3,3,3]);
  assert.equal(report.delayed.adaptiveN,20);
  assert.equal(report.delayedWithinEightDays.adaptiveN,19);
  assert.ok(report.delayed.interval95[0]<report.delayed.interval95[1]);
});
