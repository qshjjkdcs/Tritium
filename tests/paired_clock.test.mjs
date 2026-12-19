import test from 'node:test';
import assert from 'node:assert/strict';
import { debit, command, schedule, verifyPair, pgn, start, apply, end } from '../tools/paired_clock.mjs';
import { bootstrap } from '../tools/paired_score.mjs';

const slot={pair:1,family:'fixture',opening:'startpos moves f2f3 e7e5 g2g4',newWhite:true};
const move={side:'b',us:9000000,move:'d8h4',nodes:100,peak:1000};
const pair=()=>({...slot,games:[true,false].map(newWhite=>({newWhite,reason:'checkmate',
  result:'0-1',events:[{...move}]}))});
test('flag before increment and send both UCI clocks',()=>{
  assert.equal(debit(100000,100000),0);
  assert.equal(debit(100000,99999),100001);
  assert.throws(()=>debit(1,-1));
  assert.equal(command({w:1999,b:300000}), 'go wtime 1 btime 300 winc 100 binc 100');
});
test('both colours, legal replay, PGN result and reset',()=>{
  const r=pair();
  verifyPair(slot,r);
  assert.match(pgn(slot,r.games[0],0),/Qh4# 0-1/);
  r.games[1].newWhite=true;
  assert.throws(()=>verifyPair(slot,r));
  assert.throws(()=>verifyPair(slot,{...r,games:[]}));
  assert.throws(()=>schedule([slot,slot]));
});
test('reject tampering and charge failures to mover',()=>{
  for(const [failure,patch] of [['timeout',{us:10000000}],['illegal',{move:'e7e2'}],
    ['crash',{move:null,nodes:null,peak:null}]]) {
    const r=pair(), g=r.games[0];
    Object.assign(g.events[0],patch);
    assert.throws(()=>verifyPair(slot,r));
    g.reason=g.events[0].failure=failure;
    g.result='1-0';
    verifyPair(slot,r);
    assert.match(pgn(slot,g,0),/1-0$/);
  }
});
test('claim repetition with opening history and reject transpositions',()=>{
  const opening='startpos moves g1f3 g8f6 b1c3 b8c6';
  const board=start(opening);
  for(let i=0;i<2;i++)for(const move of ['f3g1','f6g8','g1f3','g8f6'])apply(board,move);
  assert.equal(end(board),'repetition');
  assert.throws(()=>schedule([{eco:'a',family:'a',opening},
    {eco:'b',family:'b',opening:'startpos moves b1c3 b8c6 g1f3 g8f6'}]));
});
test('pair bootstrap preserves correlation and infinite endpoints',()=>{
  assert.deepEqual(bootstrap([0,2]).elo95,['-Infinity','+Infinity']);
  assert.equal(bootstrap([1,1]).degenerate,true);
  assert.equal(bootstrap([0,.5,1,1.5,2]).elo,0);
  assert.deepEqual(bootstrap([0,.5,1,1.5,2]).counts,[1,1,1,1,1]);
  assert.throws(()=>bootstrap([1,3]));
});
