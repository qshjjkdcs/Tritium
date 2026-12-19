import test from 'node:test';
import assert from 'node:assert/strict';
import { latency, search } from '../tools/local_capacity.mjs';

const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
function stub(lines) {
  const commands = [];
  return { commands, newGame() { commands.push('reset'); },
    send(s) { commands.push(s); }, waitFor(pred) { return lines.find(pred); } };
}

test('reset each position and count only final depth telemetry', async () => {
  const e = stub(['info depth 6 nodes 99','info depth 7 nodes 142','bestmove e2e4']);
  assert.equal(await search(e,fen),142);
  assert.deepEqual(e.commands,['reset','position fen '+fen,'go depth 7']);
});

test('fail closed on partial searches and illegal moves', async () => {
  for (const line of ['info depth 6 nodes 45','info depth 70 nodes 45','info depth 7 nodes 0'])
    await assert.rejects(search(stub([line,'bestmove e2e4']),fen),/node count/);
  await assert.rejects(search(stub(['info depth 7 nodes 1','bestmove e2e5']),fen),/illegal/);
});

test('median and nearest-rank p95 include slow positions', () => {
  assert.deepEqual(latency([1,7,4,2]),{meanMs:3.5,medianMs:3,p95Ms:7});
  assert.equal(latency(Array.from({length:20},(_,i)=>i+1)).p95Ms,19);
  for (const values of [[],[Infinity],[-1]]) assert.throws(()=>latency(values));
});
