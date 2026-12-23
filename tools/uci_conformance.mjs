// UCI conformance test — the protocol paths desktop/mobile GUIs use when they load
// Tritium as an engine (En Croissant, ChessBase, Chessis, DroidFish ...).
// Run: node tools/uci_conformance.mjs ./Tritium.exe
import { UciEngine } from './uci_match.mjs';
import { writeFileSync } from 'node:fs';

const exe = process.argv[2] || './Tritium.exe';
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail: String(detail).slice(0, 200) }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + String(detail).slice(0, 160) : '')); };

const e = new UciEngine(exe);
let lines = [];
const orig = e._line.bind(e);
e._line = (l) => { lines.push(l); orig(l); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

try {
  e.send('uci');
  await e.waitFor(l => l === 'uciok', 10000);
  const head = lines.join('\n');
  check('uci handshake / uciok', /uciok/.test(head));
  check('id name Tritium', /^id name Tritium/m.test(head), (head.match(/^id name.*$/m) || [''])[0]);
  check('id author', /^id author \S/m.test(head));
  const opts = lines.filter(l => l.startsWith('option name'));
  const validOpt = opts.every(l => /^option name .+ type (check|spin|combo|button|string)( |$)/.test(l));
  check('option lines valid', opts.length > 0 && validOpt, opts.length + ' options');
  check('spin options have min/max', opts.filter(l => / type spin /.test(l)).every(l => / min -?\d+ max -?\d+/.test(l)));
  check('options include Hash/Threads/MultiPV', opts.some(l => /^option name Hash /.test(l)) && opts.some(l => /^option name Threads /.test(l)) && opts.some(l => /^option name MultiPV /.test(l)));

  e.send('isready'); await e.waitFor(l => l === 'readyok', 5000); check('isready -> readyok', true);
  e.send('ucinewgame'); e.send('isready'); await e.waitFor(l => l === 'readyok', 5000); check('ucinewgame -> readyok', true);

  lines = [];
  e.send('position startpos moves e2e4 e7e5 g1f3 b8c6 f1c4 g8f6'); e.send('go depth 6');
  await e.waitFor(l => l.startsWith('bestmove'), 30000);
  let infos = lines.filter(l => l.startsWith('info depth'));
  check('go depth: info lines', infos.length > 0, infos.length);
  check('info has multipv+score+pnv', infos.some(l => / multipv \d+ /.test(l) && / score (cp|mate) -?\d+ /.test(l) && / pv \S+/.test(l)));
  const bm = lines.find(l => l.startsWith('bestmove'));
  check('bestmove legal format', /^bestmove [a-h][1-8][a-h][1-8][qrbn]?/.test(bm), bm);

  lines = []; let t0 = Date.now();
  e.send('position startpos'); e.send('go movetime 100');
  await e.waitFor(l => l.startsWith('bestmove'), 15000);
  check('go movetime 100 responds', true, (Date.now() - t0) + ' ms');

  lines = [];
  e.send('position startpos'); e.send('go wtime 5000 btime 5000 winc 100 binc 100');
  await e.waitFor(l => l.startsWith('bestmove'), 20000);
  check('go with clocks responds', lines.some(l => l.startsWith('bestmove')));

  lines = [];
  e.send('position startpos'); e.send('go infinite'); await sleep(150);
  e.send('stop'); await e.waitFor(l => l.startsWith('bestmove'), 10000);
  check('go infinite + stop -> bestmove', lines.some(l => l.startsWith('bestmove')));

  lines = [];
  e.send('setoption name MultiPV value 3'); e.send('isready'); await e.waitFor(l => l === 'readyok', 5000);
  e.send('position startpos'); e.send('go depth 5');
  await e.waitFor(l => l.startsWith('bestmove'), 30000);
  const mpv = lines.filter(l => / multipv 3 /.test(l));
  check('MultiPV 3 yields multipv 3 line', mpv.length > 0, mpv.length);

  lines = [];
  e.send('setoption name Hash value 32'); e.send('setoption name Threads value 1'); e.send('isready');
  await e.waitFor(l => l === 'readyok', 5000);
  check('setoption + isready after options', true);

  lines = [];
  e.send('thiscommanddoesnotexist'); e.send('isready'); await e.waitFor(l => l === 'readyok', 5000);
  check('unknown command does not crash', true);

  lines = [];
  e.send('position fen r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 1'); e.send('go depth 4');
  await e.waitFor(l => l.startsWith('bestmove'), 30000);
  check('position fen + go works', lines.some(l => l.startsWith('bestmove')));

  lines = [];
  e.send('position startpos'); e.send('go nodes 2000');
  await e.waitFor(l => l.startsWith('bestmove'), 15000);
  check('go nodes 2000 responds', lines.some(l => l.startsWith('bestmove')));

  lines = [];
  e.send('position startpos'); e.send('go nodes 100');
  await e.waitFor(l => l.startsWith('bestmove'), 15000);
  const lastNodeInfo = lines.filter(l => /^info depth \d+ /.test(l)).pop() || '';
  const reportedNodes = Number((/ nodes (\d+) /.exec(lastNodeInfo) || [])[1]);
  check('go nodes 100 stops within one node-check interval', reportedNodes > 0 && reportedNodes <= 128, reportedNodes);

  lines = [];
  e.send('position startpos'); e.send('go ponder depth 3');
  await sleep(800);
  check('go ponder waits for ponderhit', !lines.some(l => l.startsWith('bestmove')));
  e.send('ponderhit');
  await e.waitFor(l => l.startsWith('bestmove'), 15000);
  check('ponderhit -> bestmove', true);

  e.send('quit');
  check('quit accepted', true);
} catch (err) {
  check('exception', false, err.message);
} finally {
  try { e.quit(); } catch {}
}
const failed = results.filter(r => !r.ok);
writeFileSync('BENCHMARKS/uci_conformance.json', JSON.stringify({ exe, when: new Date().toISOString(), passed: results.length - failed.length, failed: failed.length, results }, null, 1));
console.log(`\n${results.length - failed.length}/${results.length} UCI conformance checks passed`);
process.exitCode = failed.length ? 1 : 0;
