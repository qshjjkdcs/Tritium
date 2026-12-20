import { readFileSync, writeFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { plan, solves } from '../curriculum.mjs';
import { corePositions } from '../positions.mjs';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const forms = JSON.parse(read('forms.json'));
const seen = new Set();
function item(p) {
  const key = p.fen.split(' ')[0];
  if (seen.has(key)) throw Error('Shared position');
  seen.add(key);
  const board = new Chess(p.fen);
  const moves = board.moves({ verbose:true });
  const legal = moves.map(m => m.lan);
  const correct = moves.filter(m => solves(p,m)).map(m => m.lan);
  if (!correct.length || correct.length === moves.length || (!p.id && correct.length !== 1))
    throw Error('Invalid exercise ' + p.fen);
  return { ...p, legal, correct };
}
const bank = { practice:corePositions.map(item), forms:forms.map(form => form.map(item)) };
if (process.argv[2] === '--bank') {
  console.log(JSON.stringify(bank));
} else {
  // Precompute every reachable 4-session path with the real plugin scheduler.
  // Miss and assisted have identical scheduling effects. No test results enter it.
  const tree = {};
  function expand(bits, drills) {
    const day = bits.length / 3;
    const { lessons } = plan({schema:1, games:[], drills}, day, '', false, corePositions);
    if (lessons.length !== 3) throw Error('Unequal practice budget');
    tree[bits] = lessons.map(l => l.id);
    if (day === 3) return;
    for (let n=0; n<8; n++) {
      const code = n.toString(2).padStart(3,'0');
      expand(bits+code, drills.concat(lessons.map((l,i) => ({
        id:l.id, day, result:code[i] === '1' ? 'pass' : 'miss'
      }))));
    }
  }
  expand('',[]);
  const json = JSON.stringify({...bank,tree}).replaceAll('<','\\u003c');
  const html = read('pilot.html').replace('/*BANK*/', () => json);
  writeFileSync(process.argv[2],html,{flag:'wx'});
  console.log(Object.keys(tree).length,'scheduler states');
}
