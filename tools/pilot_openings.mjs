// CC0 lichess-org/chess-openings 48a8c0e733facfdc9a3723fe882e51ec28014074
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Chess } from 'chess.js';
import { UciEngine } from './uci_match.mjs';
import { openingRoot } from './match_rules.mjs';
const [source,binary]=process.argv.slice(2);
const lines=[...'abcde'].flatMap(x=>readFileSync(source+'/'+x+'.tsv','utf8')
  .trim().split(/\r?\n/).slice(1));
const rank=line=>createHash('sha256').update('1927:'+line).digest('hex');
const rows=lines.map(l=>[rank(l),...l.split('\t')]).sort();
const old=new UciEngine(binary);
const families=[], names=new Set(), codes=new Set(), roots=new Set();
try {
  await old.init();
  for (const [,eco,label,pgn] of rows) {
    const family=label.split(':')[0];
    if (names.has(family)||codes.has(eco)) continue;
    const b=new Chess();
    b.loadPgn(pgn);
    const moves=b.history({verbose:true}).map(m=>m.lan);
    if (moves.length<6 || moves.length>14 || b.isGameOver()) continue;
    const opening='startpos moves '+moves.join(' ');
    const root=openingRoot(opening);
    if (roots.has(root)) continue;
    await old.newGame();
    old.send('position '+opening);
    old.send('go depth 8');
    let cp;
    await old.waitFor(line=>{
      const m=line.match(/^info depth 8 .*score cp (-?\d+) nodes /);
      if(m) cp=Number(m[1]);
      return line.startsWith('bestmove ');
    });
    if (!(Math.abs(cp)<=45)) continue;
    families.push({eco,family,opening,cp});
    names.add(family);
    codes.add(eco);
    roots.add(root);
    if (families.length===50) break;
  }
  console.error('selected',families.length);
  console.log(JSON.stringify(families,null,2));
} finally { old.quit(); }
