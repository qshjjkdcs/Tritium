import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { plan, rng, pairFile, verifyPair, pgn } from './paired_clock.mjs';

function elo(p) {
  return p===0 ? '-Infinity' : p===1 ? '+Infinity' : 400*Math.log10(p/(1-p));
}
export function bootstrap(pairs) {
  const n=pairs.length;
  if(n<2||pairs.some(x=>![0,.5,1,1.5,2].includes(x)))throw Error('invalid pair scores');
  const counts=[0,0,0,0,0];
  for(const x of pairs) counts[2*x]++;
  const p=pairs.reduce((a,b)=>a+b)/(2*n);
  const sd=Math.sqrt(pairs.reduce((a,x)=>a+(x/2-p)**2,0)/(n-1));
  const random=rng(), samples=[];
  for(let k=0;k<10000;k++) {
    let sum=0;
    for(let i=0;i<n;i++)sum+=pairs[Math.floor(random()*n)];
    samples.push(sum/(2*n));
  }
  samples.sort((a,b)=>a-b);
  const bounds=[samples[249],samples[9749]];
  return {counts,score:p,sd,elo:elo(p),score95:bounds,elo95:bounds.map(elo),
    degenerate:bounds[0]===bounds[1],plannedPairs:Math.max(1000,
      Math.ceil((2.802*sd/(1/(1+10**(-10/400))-.5))**2))};
}
export function summarize(dir,out) {
  const {slots}=plan(dir);
  const campaign=createHash('sha256').update(readFileSync(join(dir,'registration.json'))).digest('hex');
  const totals=()=>({nodes:0,wallUs:0,peakBytes:0,requests:0,maxUs:0,missingStats:0,
    timeout:0,crash:0,illegal:0});
  const stats={old:totals(),new:totals()},scores=[],reasons={};
  let wins=0,draws=0,losses=0;
  for(const slot of slots) {
    const file=pairFile(out,slot.pair);
    const pair=JSON.parse(readFileSync(file,'utf8'));
    if(pair.campaign!==campaign)throw Error('registration mismatch');
    verifyPair(slot,pair);
    const expected=pair.games.map((g,i)=>pgn(slot,g,i)).join('\n\n')+'\n';
    if(readFileSync(file+'.pgn','utf8').replaceAll('\r\n','\n')!==expected)throw Error('PGN differs');
    let points=0;
    for(const g of pair.games) {
      if(g.result==='1/2-1/2'){draws++;points+=0.5;}
      else if(g.newWhite===(g.result==='1-0')){wins++;points++;}
      else losses++;
      reasons[g.reason]=(reasons[g.reason]||0)+1;
      for(const e of g.events) {
        const t=stats[(e.side==='w')===g.newWhite?'new':'old'];
        t.requests++;
        t.wallUs+=e.us;
        t.maxUs=Math.max(t.maxUs,e.us);
        t.peakBytes=Math.max(t.peakBytes,e.peak??0);
        t.nodes+=e.nodes??0;
        if(e.nodes===null||e.peak===null)t.missingStats++;
        if(e.failure)t[e.failure]++;
      }
    }
    scores.push(points);
  }
  return {campaign,pilotOnly:true,wins,draws,losses,stats,reasons,scores,...bootstrap(scores)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(summarize(...process.argv.slice(2)),null,2));
