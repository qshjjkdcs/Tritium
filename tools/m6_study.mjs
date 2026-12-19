import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Chess } from 'chess.js';
import { fitIsotonic, selectWeight, report } from './m6_calibration.mjs';

const digest = '8963b6a1620a0e9c77e5515a0744ec133e86869487188af047bb0a74400dee37';
const excluded = new Set(['german11','drnykterstein','anonymous','?','']);
export function period(day) {
  if (day>=1 && day<=10) return 'history';
  if (day>=12 && day<=17) return 'development';
  if (day>=19 && day<=23) return 'calibration';
  if (day>=25 && day<=31) return 'final';
  return null;
}

function catalog(text) {
  const games=[], ids=new Set();
  for (const raw of text.split(/\n\n(?=\[Event )/)) {
    const h={};
    for (const [,key,value] of raw.matchAll(/^\[(\w+) "([^"]*)"\]$/gm)) h[key]=value;
    if (!/^2013\.01\.\d\d$/.test(h.UTCDate) || !/^(180|300|600)\+0$/.test(h.TimeControl)) continue;
    const stage=period(Number(h.UTCDate.slice(-2)));
    if (!stage || h.FEN || h.Variant) continue;
    const players=[h.White.toLowerCase(),h.Black.toLowerCase()];
    if (players.some(x=>excluded.has(x)) || players[0]===players[1]) continue;
    if (!h.Site || ids.has(h.Site)) throw new Error('missing or repeated source ID');
    ids.add(h.Site);
    games.push({raw,stage,players});
  }
  return games;
}

export function cohorts(games, size=60) {
  const counts=new Map();
  for (const g of games) if (g.stage==='history')
    for (const name of g.players) counts.set(name,(counts.get(name)||0)+1);
  const ranked=[...counts.keys()].sort((a,b)=>counts.get(b)-counts.get(a) || (a<b?-1:1));
  if (ranked.length<size) throw new Error('insufficient target accounts');
  const selected=new Set(ranked.slice(0,size));
  const stages=['development','calibration','final'];
  return [...selected].map((name,i)=>{
    const stage=stages[i%3];
    const rows=games.filter(g=>(g.stage==='history'||g.stage===stage)
      && g.players.includes(name) && !g.players.every(p=>selected.has(p)));
    return {name,stage,rows};
  });
}

function evaluate(groups, stage) {
  const games=[];
  const stats={targets:0,history:0,skipped:0,games:0,decisions:0,covered:0};
  for (const group of groups) {
    if (group.stage!==stage) continue;
    const train=[], test=[];
    for (const {raw,players,stage:part} of group.rows) {
      const board=new Chess();
      try { board.loadPgn(raw.trim()); } catch { stats.skipped++; continue; }
      const moves=board.history({verbose:true}).map(m=>m.lan);
      if (moves.length<4) { stats.skipped++; continue; }
      const dest=part==='history'?train:test;
      const split=part==='history'?'train':'test';
      dest.push([split,split+dest.length,players[0]===group.name?'w':'b',...moves].join(' '));
    }
    if (!test.length) continue;
    const cmd=process.platform==='win32'?'./holdout.exe':'./holdout';
    const r=spawnSync(cmd,['--forecasts'],{input:[...train,...test].join('\n')+'\n',
      encoding:'utf8',maxBuffer:128*1024*1024,timeout:120000});
    if (r.status!==0) throw new Error('forecast export failed for '+stage+': '+r.stderr);
    const grouped=test.map(()=>[]);
    for (const line of r.stdout.trim().split('\n')) {
      const [game,covered,uniformHit,hit,truth,p]=JSON.parse(line);
      if (hit!==Number(truth===0) || !p[truth]) throw new Error('invalid forecast');
      grouped[game-1].push({covered,uniformHit,truth,p});
      stats.decisions++;
      stats.covered+=covered;
    }
    if (grouped.some(g=>!g.length)) throw new Error('empty evaluation game');
    games.push(...grouped);
    stats.targets++;
    stats.history+=train.length;
    stats.games+=test.length;
  }
  return {games,stats};
}

export function study(groups, load=evaluate) {
  const dev=load(groups,'development');
  const blocks=fitIsotonic(dev.games);
  const cal=load(groups,'calibration');
  const selection=selectWeight(blocks,cal.games);
  const final=load(groups,'final');
  return {digest,development:dev.stats,calibration:cal.stats,final:final.stats,
    blocks:blocks.length,selection,
    covered:report(final.games,blocks,selection.weight,true),
    overall:report(final.games,blocks,selection.weight,false)};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const bytes=readFileSync(process.argv[2]);
  if (createHash('sha256').update(bytes).digest('hex')!==digest)
    throw new Error('expected original decompressed January 2013 PGN');
  console.log(JSON.stringify(study(cohorts(catalog(bytes.toString('utf8')))),null,2));
}
