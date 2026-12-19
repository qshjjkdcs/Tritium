import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { Chess } from '../tools/node_modules/chess.js/dist/esm/chess.js';
import { summarize } from '../tools/paired_score.mjs';

const base='BENCHMARKS/clock_pilot';
const logs=base+'/logs';
const read=file=>readFileSync(file,'utf8').replaceAll('\r\n','\n');
const report=JSON.parse(read(base+'/summary.json'));

test('published registered pair decisions and bootstrap are reproducible',()=>{
  assert.deepEqual(summarize(base,logs),report);
});

test('independent PGN-first pass checks every position, clock, node and outcome',()=>{
  const totals={old:{nodes:0,wallUs:0},new:{nodes:0,wallUs:0}};
  const results={'1-0':0,'1/2-1/2':0,'0-1':0};
  const files=readdirSync(logs).filter(f=>f.endsWith('.pgn'));
  assert.equal(files.length,50);
  for(const file of files) {
    const data=JSON.parse(read(logs+'/'+file.slice(0,-4)));
    const texts=read(logs+'/'+file).trim().split(/\n\n(?=\[Event )/);
    assert.equal(texts.length,2);
    for(const [i,text] of texts.entries()) {
      const b=new Chess();
      b.loadPgn(text);
      const headers=b.getHeaders(), history=b.history({verbose:true});
      const game=data.games[i];
      const prefix=data.opening.split(' ').slice(2);
      assert.deepEqual(history.map(m=>m.lan),prefix.concat(game.events.map(e=>e.move)));
      assert.equal(headers.White,game.newWhite?'new':'old');
      assert.equal(headers.Black,game.newWhite?'old':'new');
      assert.equal(headers.Result,game.result);
      const clock={old:10000000,new:10000000};
      const visits=new Map();
      const key=fen=>fen.split(' ').slice(0,4).join(' ');
      visits.set(key(history[0].before),1);
      for (const [j,m] of history.entries()) {
        const k=key(m.after);
        visits.set(k,(visits.get(k)??0)+1);
        if(j<history.length-1)assert.ok(visits.get(k)<3);
        if(j<prefix.length)continue;
        const e=game.events[j-prefix.length];
        const arm=m.color==='w'?headers.White:headers.Black;
        assert.equal(e.side,m.color);
        assert.ok(clock[arm]>e.us && e.us>0);
        clock[arm]+=100000-e.us;
        totals[arm].nodes+=e.nodes;
        totals[arm].wallUs+=e.us;
      }
      if(b.isCheckmate()) {
        assert.equal(headers.Termination,'checkmate');
        assert.equal(headers.Result,b.turn()==='w'?'0-1':'1-0');
        results[(headers.White==='new')===(headers.Result==='1-0')?'1-0':'0-1']++;
      } else {
        assert.equal(headers.Result,'1/2-1/2');
        results['1/2-1/2']++;
        if(headers.Termination==='repetition')assert.equal(visits.get(key(b.fen())),3);
        else if(headers.Termination==='fifty')assert.ok(+b.fen().split(' ')[4]>=100);
        else {assert.equal(headers.Termination,'material'); assert.ok(b.isInsufficientMaterial());}
      }
    }
  }
  assert.deepEqual(Object.values(results),[report.wins,report.draws,report.losses]);
  for(const arm of ['old','new'])
    for(const [key,value] of Object.entries(totals[arm]))assert.equal(value,report.stats[arm][key]);
});
