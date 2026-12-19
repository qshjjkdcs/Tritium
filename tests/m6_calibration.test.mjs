import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fitIsotonic, calibrate, selectWeight, report } from '../tools/m6_calibration.mjs';
import { period, cohorts, study } from '../tools/m6_study.mjs';

const row = (x,truth=0,covered=1)=>({p:[x,1-x],truth,uniformHit:0,covered});
test('pool ties and adjacent violations, ignore uncovered rows',()=>{
  const fit=fitIsotonic([[row(.5,1,0),row(.6),row(.6,1),row(.7,1),row(.8)]]);
  assert.deepEqual(fit.map(b=>[b.n,b.rate]),[[3,1/3],[1,1]]);
  assert.throws(()=>fitIsotonic([[row(.5,0,0)]]));
  assert.throws(()=>selectWeight(fit,[]));
});

test('legal order and ties survive sharpening, softening and weight zero',()=>{
  for (const p of [[1],[.5,.5],[.4,.4,.15,.05],[.6,.3,.1]]) {
    for (const rate of [0,.3,.55,1]) {
      const blocks=[{upper:1,rate}];
      const q=calibrate(p,blocks,1);
      assert.ok(Math.abs(q.reduce((a,b)=>a+b)-1)<1e-12);
      assert.deepEqual(calibrate(p,blocks,0),p);
      for (let i=0;i<p.length;i++) {
        assert.ok(q[i]>0);
        if (i) assert.equal(Math.sign(q[i]-q[i-1]),Math.sign(p[i]-p[i-1]));
      }
    }
  }
});

test('embargoes and cohort assignment ignore later volume and exclude mutual games',()=>{
  assert.deepEqual([0,11,18,24,32].map(period),Array(5).fill(null));
  assert.deepEqual([10,12,19,31].map(period),['history','development','calibration','final']);
  const games=['a','b','c'].map((p,i)=>({stage:'history',players:[p,'z'+i]}));
  const groups=cohorts([...games,{stage:'final',players:['a','c']},
    ...Array(10).fill({stage:'final',players:['x','y']})],3);
  assert.deepEqual(groups.map(g=>g.name),['a','b','c']);
  assert.ok(groups.every(g=>g.rows.length===1));
});

test('final labels cannot change the fitted weight and uncovered predictions stay uniform',()=>{
  const run=truth=>study([],(_,part)=>({games:part==='final'
    ? [[row(.6,truth),row(.5,1,0)],[row(.6,truth)]] : [[row(.6)]]}));
  const a=run(0), b=run(1);
  assert.deepEqual(a.selection,b.selection);
  assert.equal(a.selection.weight,1);
  assert.equal(a.overall.decisions,3);
  assert.equal(a.covered.decisions,2);
  assert.ok(Math.abs(a.overall.calibrated.loss-(2*a.covered.calibrated.loss+Math.log(2))/3)<1e-10);
  assert.ok(b.overall.calibrated.loss>a.overall.calibrated.loss);
});

test('paired whole-game resampling recomputes bins and yields zero for identical arms',()=>{
  const games=[[row(.75),row(.75),row(.75)],[row(.75,1)]];
  const r=report(games,[],0,false);
  assert.equal(r.baseline.ece,0);
  assert.deepEqual(r.differences.baseline.ece.ci95,[0,0]);
  assert.deepEqual(r.differences.baseline.loss.ci95,[0,0]);
  assert.deepEqual(r.differences.uniform.loss.ci95.map(x=>+x.toFixed(6)),[-0.405465,0.693147]);
});

test('C++ forecast export is frozen, anonymous and agrees with the baseline',()=>{
  const exe=process.platform==='win32'?'./holdout.exe':'./holdout';
  const input='train a w e2e4\ntest private-id w e2e4 e7e5 g1f3\ntest b w d2d4\n';
  const run=(args,env)=>spawnSync(exe,args,{input,encoding:'utf8',env:{...process.env,...env}});
  const out=run(['--forecasts'],{TRITIUM_HOLDOUT_TEMP:'4',TRITIUM_HOLDOUT_CALIB:'0,0'});
  assert.equal(out.status,0,out.stderr);
  assert.doesNotMatch(out.stdout,/private|e2e4/);
  const rows=out.stdout.trim().split('\n').map(s=>JSON.parse(s));
  assert.deepEqual(rows.map(r=>r.slice(0,2)),[[1,1],[1,0],[2,1]]);
  assert.deepEqual(rows[0][5],rows[2][5]);
  const base=JSON.parse(run([],{TRITIUM_HOLDOUT_TEMP:'1.1',TRITIUM_HOLDOUT_ALPHA:'0.5',
    TRITIUM_HOLDOUT_CALIB:'',TRITIUM_HOLDOUT_CALIB_BINS:''}).stdout);
  const games=rows.map(([,covered,uniformHit,,truth,p])=>[{covered,uniformHit,truth,p}]);
  const result=report(games,[],0,false);
  for (const [a,b] of [[base.adaptive,result.baseline],[base.uniform,result.uniform]]) {
    assert.ok(Math.abs(a.logLoss-b.loss)<1e-9);
    assert.ok(Math.abs(a.ece-b.ece)<1e-9);
  }
});
