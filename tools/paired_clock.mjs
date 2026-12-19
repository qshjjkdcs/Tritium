import { Chess } from 'chess.js';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync, realpathSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { UciEngine } from './uci_match.mjs';
import { openingRoot } from './match_rules.mjs';

const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const read = path => JSON.parse(readFileSync(path,'utf8'));
function check(ok,why) { if(!ok) throw Error(why); }
export const settings={Threads:1,Hash:64,MultiPV:1,'Move Overhead':10,HumanLike:false,ModularEval:false,Contempt:0};
export function rng(seed=1927) {
  return ()=> (seed=(Math.imul(1664525,seed)+1013904223)>>>0)/2**32;
}
export function schedule(openings) {
  const random=rng(), list=[...openings];
  for (const key of [r=>r.eco,r=>r.family,r=>openingRoot(r.opening)])
    check(new Set(list.map(key)).size===list.length,'duplicate family or root');
  for(let i=list.length-1;i>0;i--) {
    const j=Math.floor(random()*(i+1));
    [list[i],list[j]]=[list[j],list[i]];
  }
  return list.map((r,i)=>({...r,pair:i+1,newWhite:random()<0.5}));
}
export function start(opening) {
  check(opening.startsWith('startpos moves '),'expected startpos moves');
  const board=new Chess();
  for(const move of opening.split(' ').slice(2)) {
    check(!board.isGameOver(),'terminal prefix');
    apply(board,move);
  }
  check(!board.isGameOver(),'terminal opening');
  return board;
}
export function apply(board,move) {
  check(/^[a-h][1-8][a-h][1-8][nbrq]?$/.test(move),'invalid move');
  const m=board.move({from:move.slice(0,2),to:move.slice(2,4),promotion:move[4]});
  check(m.lan===move,'promotion mismatch');
}
export function end(board) {
  if(board.isCheckmate())return 'checkmate';
  if(board.isStalemate())return 'stalemate';
  if(board.isInsufficientMaterial())return 'material';
  if(board.isThreefoldRepetition())return 'repetition';
  if(board.isDrawByFiftyMoves())return 'fifty';
  return null;
}
export function command(clock) {
  const ms=x=>Math.max(1,Math.floor(x/1000));
  return 'go wtime '+ms(clock.w)+' btime '+ms(clock.b)+' winc 100 binc 100';
}
export function debit(left,us) {
  check(Number.isSafeInteger(us)&&us>=0,'invalid elapsed');
  return us>=left ? 0 : left-us+100000;
}
export const clockStart=()=>({w:10000000,b:10000000});
export const result=(reason,turn)=>['stalemate','material','repetition','fifty'].includes(reason)
  ? '1/2-1/2' : turn==='w' ? '0-1':'1-0';

async function request(engine,position,clock,side) {
  let nodes=null,peak=null,line,failed=false;
  const before=process.hrtime.bigint();
  try {
    engine.send('position '+position);
    engine.send(command(clock));
    line=await engine.waitFor(s=>{
      const m=s.match(/^info string pilot (\d+) (\d+)$/);
      if(m) {nodes=Number(m[1]);peak=Number(m[2]);}
      return /^bestmove\b/.test(s);
    },Math.ceil(clock[side]/1000)+20);
  } catch { failed=true; }
  const us=Number((process.hrtime.bigint()-before+999n)/1000n);
  const event={side,us,nodes,peak,move:line?.split(/\s+/)[1]??null};
  if(!debit(clock[side],us))event.failure='timeout';
  else if(failed)event.failure='crash';
  else check(Number.isSafeInteger(nodes)&&nodes>=0&&Number.isSafeInteger(peak)&&peak>0,
    'missing instrumented engine telemetry');
  return event;
}

async function game(paths,slot,newWhite) {
  const board=start(slot.opening),clock=clockStart(),events=[],moves=[];
  const engines={w:new UciEngine(paths[newWhite?'new':'old']),b:new UciEngine(paths[newWhite?'old':'new'])};
  try {
    for(const e of Object.values(engines)) {
      await e.init();
      for(const [name,value] of Object.entries(settings)) e.send('setoption name '+name+' value '+value);
      await e.newGame();
    }
    let reason;
    while(!(reason=end(board))) {
      const side=board.turn();
      const event=await request(engines[side],slot.opening+(moves.length?' '+moves.join(' '):''),clock,side);
      events.push(event);
      if(event.failure) {reason=event.failure;break;}
      try {apply(board,event.move);}
      catch {reason=event.failure='illegal';break;}
      clock[side]=debit(clock[side],event.us);
      moves.push(event.move);
    }
    return {newWhite,reason,result:result(reason,board.turn()),events};
  } finally { for(const e of Object.values(engines))e.quit(); }
}

export function verifyPair(slot,pair) {
  check(pair.pair===slot.pair && pair.opening===slot.opening && pair.family===slot.family &&
    pair.games.length===2,'pair mismatch');
  for(const [i,g] of pair.games.entries()) {
    check(g.newWhite===(i===0?slot.newWhite:!slot.newWhite),'colour mismatch');
    const board=start(slot.opening),clock=clockStart();
    let failure;
    for(const e of g.events) {
      check(!failure&&!end(board)&&e.side===board.turn(),'invalid turn');
      const left=debit(clock[e.side],e.us);
      if(!left)failure='timeout';
      else if(e.failure==='crash'&&e.move===null)failure='crash';
      else {
        check(Number.isSafeInteger(e.nodes)&&e.nodes>=0&&Number.isSafeInteger(e.peak)&&e.peak>0,'invalid telemetry');
        try {apply(board,e.move);} catch {failure='illegal';}
      }
      check(failure===e.failure,'failure mismatch');
      clock[e.side]=left;
    }
    check(g.reason && g.reason===(failure||end(board)) && g.result===result(g.reason,board.turn()),'result mismatch');
  }
}

export function pgn(slot,g,i) {
  const b=start(slot.opening);
  b.header('Event','Tritium pilot','Site','Local','Round',slot.pair+'.'+(i+1),
    'White',g.newWhite?'new':'old','Black',g.newWhite?'old':'new',
    'Result',g.result,'TimeControl','10+0.1','ECO',slot.eco,'Termination',g.reason);
  for(const e of g.events)if(!e.failure)apply(b,e.move);
  const text=b.pgn({maxWidth:88});
  const replay=new Chess();
  replay.loadPgn(text);
  check(replay.fen()===b.fen()&&replay.getHeaders().Result===g.result,'PGN mismatch');
  return text;
}

export function plan(dir) {
  const path=join(dir,'openings.json'), pins=read(join(dir,'registration.json'));
  check(sha(path)===pins.openings,'opening hash mismatch');
  const slots=schedule(read(path));
  check(slots.length===50,'expected 50 families');
  return {slots,pins};
}
export const pairFile=(dir,i)=>join(dir,'pair-'+String(i).padStart(2,'0')+'.json');
async function run() {
  const [dir,bin,out]=process.argv.slice(2);
  const {slots,pins}=plan(dir);
  const paths={};
  for(const arm of ['old','new']) {
    paths[arm]=realpathSync(join(bin,arm,'Tritium.exe'));
    check(sha(paths[arm])===pins[arm],'binary mismatch');
  }
  const campaign=sha(join(dir,'registration.json'));
  mkdirSync(out,{recursive:true});
  for(const slot of slots) {
    const path=pairFile(out,slot.pair);
    if(existsSync(path)) {
      const saved=read(path);
      check(saved.campaign===campaign,'wrong campaign');
      verifyPair(slot,saved);
      continue;
    }
    const pair={...slot,campaign,started:new Date().toISOString(),games:[]};
    const tmp=path+'.'+Date.now()+'.partial';
    writeFileSync(tmp,JSON.stringify(pair),{flag:'wx'});
    for(const white of [slot.newWhite,!slot.newWhite]) {
      pair.games.push(await game(paths,slot,white));
      writeFileSync(tmp,JSON.stringify(pair));
    }
    verifyPair(slot,pair);
    const text=pair.games.map((g,i)=>pgn(slot,g,i)).join('\n\n');
    writeFileSync(tmp+'.pgn',text+'\n');
    renameSync(tmp+'.pgn',path+'.pgn');
    renameSync(tmp,path);
    console.log('Verified pair '+slot.pair+' of '+slots.length);
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  run().catch(e=>{console.error(e);process.exitCode=1;});
