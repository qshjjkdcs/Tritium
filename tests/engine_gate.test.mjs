import test from 'node:test';
import assert from 'node:assert/strict';
import { assess, schedule } from '../tools/engine_gate.mjs';

function fixture(n = 1, scores = [0, 0, 1]) {
  const policies = { conventional:'a'.repeat(64), incumbent:'b'.repeat(64), challenger:'c'.repeat(64) };
  const plan = { policies, resources:'d'.repeat(64), opponent:'e'.repeat(64), margin:0.02,
    maxPlies:100, maxMemoryMB:512, maxLatencyUs:500, training:['train'], families:[] };
  const records = [];
  const starts = ['a2a3','a2a4','b2b3','b2b4','c2c3','c2c4','b1a3','b1c3'];
  for (const move of starts.slice(0,n)) {
    const opening = 'startpos moves ' + move + ' a7a6';
    plan.families.push({family:move,opening});
    for (const [i,arm] of Object.keys(policies).entries()) {
      for (const aIsWhite of [true,false]) {
        const whiteWins = scores[i] === 0.5 || aIsWhite === Boolean(scores[i]);
        const moves = whiteWins ? ['e2e4','f7f6','d2d3','g7g5','d1h5']
          : ['f2f3','e7e5','g2g4','d8h4'];
        records.push({ game:'g'+records.length, family:move, opening, arm, aIsWhite,
          policy:policies[arm], resources:plan.resources, opponent:plan.opponent,
          clockOk:true, peakMemoryMB:100, maxLatencyUs:50, moves, plies:moves.length,
          reason:'checkmate', result:whiteWins ? '1-0' : '0-1' });
      }
    }
  }
  return [plan,records];
}

function scheduledFixture(n, scores) {
  const [plan, rows] = fixture(n, scores);
  Object.assign(plan, {seed:17, trainingOpenings:['startpos moves e2e4']});
  const records = schedule(plan).games.map(slot => ({
    ...rows.find(r=>r.family===slot.family && r.arm===slot.arm && r.aIsWhite===slot.aIsWhite),
    ...slot
  }));
  return [plan,records];
}

test('historical results without a frozen schedule cannot advance', async () => {
  const report = await assess(...fixture(8));
  assert.ok(report.conventional.lower > report.margin);
  assert.equal(report.scheduleVerified, false);
  assert.equal(report.decision, 'inconclusive');
});

test('one sweep is inconclusive, eight extreme pairs clear both bounds for review only', async () => {
  const one = await assess(...fixture());
  assert.equal(one.decision,'inconclusive');
  assert.equal(one.conventional.mean,1);
  const [plan,records] = scheduledFixture(8);
  const report = await assess(plan, records);
  assert.equal(report.scheduleVerified,true);
  assert.equal(report.decision,'review');
  assert.equal(report.live,false);
  assert.equal(report.incumbent.lower,1-Math.sqrt(2*Math.log(40)/8));
  assert.equal((await assess({...plan,margin:0.05},records)).decision,'inconclusive');
});

test('a tie against either control and a reversed effect cannot clear the gate', async () => {
  for (const scores of [[0,1,1],[1,0,1],[1,1,0],[0.5,0.5,0.5]]) {
    const r = await assess(...scheduledFixture(8,scores));
    assert.equal(r.decision,'inconclusive');
    assert.equal(r.incumbent.mean,scores[2]-scores[1]);
  }
});

test('reject incomplete or duplicate pairs, changed pins, clock and resource violations', async () => {
  for (const patch of [{game:'g1'},{aIsWhite:false},{policy:'bad'},{resources:'bad'},
    {opponent:'bad'},{clockOk:false},{peakMemoryMB:513},{maxLatencyUs:501},
    {opening:'startpos'},{family:'unknown'}]) {
    const [plan,records] = fixture();
    Object.assign(records[0],patch);
    await assert.rejects(assess(plan,records));
  }
  const [plan,records] = fixture();
  await assert.rejects(assess(plan,records.slice(1)),/six/);
});

test('reject training leakage, repeated openings and duplicate families', async () => {
  const [p,r] = fixture(2);
  await assert.rejects(assess({...p,training:['a2a3']},r),/training/);
  p.families[1].opening = p.families[0].opening;
  await assert.rejects(assess(p,r),/repeated/);
  p.families[1].family = p.families[0].family;
  await assert.rejects(assess(p,r),/duplicate/);
});

test('replay rejects swapped outcomes, illegal moves and capped draws', async () => {
  const [p,r] = fixture();
  r[0].result = '1-0';
  await assert.rejects(assess(p,r),/unverified/);
  r[0].moves[0] = 'e2e5';
  await assert.rejects(assess(p,r),/Invalid move/);
  Object.assign(r[0],{moves:['e2e4'],plies:1,result:'1/2-1/2',reason:'ply-limit'});
  await assert.rejects(assess({...p,maxPlies:1},r),/censored/);
});

test('replayed repetition draws contribute half a point to every arm', async () => {
  const [plan, records] = fixture();
  for (const r of records) {
    const cycle = ['g1f3','g8f6','f3g1','f6g8'];
    Object.assign(r,{moves:cycle.concat(cycle),plies:8,result:'1/2-1/2',reason:'repetition'});
  }
  const report = await assess(plan,records);
  assert.equal(report.pairs[0].challenger,0.5);
  assert.equal(report.conventional.mean,0);
});

test('preflight pairs both colours for each policy and replays with measured records', async () => {
  const [plan,records] = fixture(2);
  Object.assign(plan, {seed:17, trainingOpenings:['startpos moves e2e4']});
  const p = schedule(plan);
  assert.deepEqual(schedule(plan),p);
  assert.notDeepEqual(schedule({...plan,seed:42}).games,p.games);
  assert.equal(p.canClear,false);
  assert.equal(p.games.length,12);
  for (let i=0; i<p.games.length; i+=2) {
    const [a,b] = p.games.slice(i,i+2);
    assert.equal(a.arm,b.arm);
    assert.equal(a.family,b.family);
    assert.notEqual(a.aIsWhite,b.aIsWhite);
  }
  const measured = p.games.map(slot => ({
    ...records.find(r=>r.family===slot.family && r.arm===slot.arm && r.aIsWhite===slot.aIsWhite),
    ...slot
  }));
  assert.equal((await assess(plan,measured)).decision,'inconclusive');
  await assert.rejects(assess(plan,[...measured].reverse()),/fixed schedule/);
  await assert.rejects(assess(plan,p.games),/resource/);
});

test('preflight rejects transpositions, terminal roots and missing controls', async () => {
  const [plan,records] = fixture(2);
  assert.throws(()=>schedule(plan),/seed/);
  plan.seed=1;
  assert.throws(()=>schedule(plan),/training roots/);
  plan.trainingOpenings=['startpos moves e2e4'];
  plan.families[0].opening='startpos moves g1f3 g8f6 b1c3 b8c6';
  plan.families[1].opening='startpos moves b1c3 b8c6 g1f3 g8f6';
  assert.throws(()=>schedule(plan),/repeated/);
  await assert.rejects(assess(plan,records),/repeated/);
  plan.families[1].opening=plan.trainingOpenings[0];
  assert.throws(()=>schedule(plan),/training opening/);
  plan.families[1].opening='startpos moves f2f3 e7e5 g2g4 d8h4';
  assert.throws(()=>schedule(plan),/terminal/);
});
