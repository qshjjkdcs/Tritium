import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Chess } from 'chess.js';
import { practice } from './practice.mjs';
import { connect, compare } from './engine.mjs';
import { estimate, validate, profilePath } from './model.mjs';
import { analyze, summarize, replay, matingStudy } from './coach.mjs';

const fool = '1. f3 e5 2. g4 Qh4# 0-1';
const empty = { games: [] };
const fake = { name: 'fixture', search: async () => [] };
const engine = process.env.TRITIUM;
const flags = { skip: !engine };
const info = (rank, cp, pv) => 'info depth 5 multipv ' + rank + ' score cp ' + cp + ' nodes 100 pv ' + pv;

test('reject incomplete, illegal, custom starts and inconsistent results', () => {
  for (const bad of ['1. e4 *', '1. e5 1-0', fool.replace('0-1','1-0'), '[Result "1-0"]\n\n' + fool,
    '[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/8/4K3 w - - 0 1"]\n\n1. Kd2 1/2-1/2'])
    assert.throws(() => replay(bad));
});

test('root perspective, verified variations and exact scores only', () => {
  const board = new Chess();
  board.move('e4');
  const best = info(1, 40, 'e7e5 g1f3');
  const actual = info(2, -110, 'f7f6');
  const get = lines => compare(lines, board.fen(), 'f7f6', 5);
  assert.equal(get([best, actual]).loss, 150);
  for (const last of ['bestmove (none)', 'bestmove f7f6', ''])
    assert.equal(compare([best,actual,last],board.fen(),'f7f6',5,true),null);
  assert.deepEqual(get([best, actual]).best.san, ['e5','Nf3']);
  assert.equal(get([best, actual.replace('cp -110','mate -3')]).loss, null);
  assert.equal(get([best, actual.replace('nodes','lowerbound nodes')]), null);
  assert.equal(get([best, actual.replace('depth 5','depth 4')]), null);
  assert.throws(() => get([best + ' e7e6', actual]));
});

test('disagreement between depths is not a diagnosis', async () => {
  const search = async () => [info(1, 200, 'e2e4'), info(2, 0, 'f2f3'),
    info(1, 200, 'd2d4').replace('depth 5','depth 4'), info(2, 0, 'f2f3').replace('depth 5','depth 4'), 'bestmove e2e4'];
  const { report } = await analyze({ search }, replay('1. f3 0-1'), 'w', 5, empty);
  assert.equal(report.counts.uncertain, 1);
  assert.equal(report.lessons.length, 0);
});

test('mate evidence works independently of a numeric cp score', async () => {
  const { report } = await analyze(fake, replay(fool), 'w', 5, empty);
  assert.equal(report.lessons[0].kind, 'allows-mate');
  const html = practice(report);
  assert.match(html, /Your opponent can play Qh4#/);
  assert.doesNotMatch(html, /<script src=|https?:/);
  const b = new Chess(report.lessons[0].fen);
  b.move(report.lessons[0].line[0]);
  assert.ok(!b.moves().includes('Qh4#'));
  const missed = await analyze(fake, replay('1. f3 e5 2. g4 Nc6 1/2-1/2'), 'b', 5, empty);
  assert.deepEqual(missed.report.lessons[0].line, ['Qh4#']);
  assert.equal(missed.report.lessons[0].kind, 'missed-mate');
});

test('personalization uses distinct past games, supports recovery and removes the current game', async () => {
  const repeated = Array.from({length:3}, (_,i) => ({id:String(i), evidence:{ opening:1 }}));
  const flag = (topic, ply) => ({ topic, ply, kind:'review', cpLoss:150, earlierCpLoss:120, line:['e4'] });
  const rows = [flag('endgame', 1), flag('opening', 2)];
  assert.equal(summarize(rows, [], false).lessons[0].topic, 'endgame');
  assert.equal(summarize(rows, repeated, false).lessons[0].topic, 'opening');
  assert.equal(estimate(repeated, 'opening').hint, 'guided');
  const clean = Array.from({length:8}, () => ({ evidence:{ opening:0 }}));
  assert.equal(estimate(repeated.concat(clean),'opening').repeated, false);
  assert.equal(estimate(clean,'opening').hint,'independent');
  const first = await analyze(fake, replay(fool), 'w', 5, empty);
  const again = await analyze(fake, replay(fool), 'w', 5, { games:[first.game] });
  assert.deepEqual(again, first);
  assert.throws(() => validate({ schema:1, games:[first.game,first.game] }));
  assert.throws(() => profilePath('../escape'));
});

test('missing engine fails promptly', async () => {
  await assert.rejects(connect('./missing-tritium-binary', 500));
});

test('compiled Tritium identifies the actual mating move on Black', flags, async () => {
  const teacher = await connect(engine);
  try {
    const { report } = await analyze(teacher, replay(fool), 'b', 5, empty, true);
    assert.equal(report.reinforce.played, 'Qh4#');
    assert.equal(report.records[0].cpLoss >= 0, true);
  } finally { teacher.close(); }
});

test('CLI defaults to no storage and supports consent, duplicate suppression, export and deletion', flags, t => {
  const home = mkdtempSync(join(tmpdir(), 'deuterium-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const file = join(home, 'example.pgn');
  writeFileSync(file, '[White "Private Name"]\n\n' + fool);
  const run = (...args) => spawnSync(process.execPath, ['cli.mjs', ...args], {
    env: { ...process.env, HOME: home, USERPROFILE: home }, encoding:'utf8', timeout:15000
  });
  const opts = ['review', file, '--engine', resolve(engine), '--side', 'w'];
  const profile = ['--profile', 'test'];
  assert.equal(JSON.parse(run(...opts).stdout).storage, 'off');
  assert.equal(run(...opts,...profile).status, 1);
  assert.ok(!existsSync(join(home,'.deuterium')));
  assert.equal(JSON.parse(run(...opts,...profile,'--consent').stdout).storage,'saved');
  assert.equal(JSON.parse(run(...opts,...profile,'--consent').stdout).storage,'duplicate');
  const saved = run('export', ...profile).stdout;
  assert.equal(JSON.parse(saved).games.length, 1);
  assert.doesNotMatch(saved, /Private Name|Qh4|"fen"/);
  assert.equal(run('delete', ...profile).status, 1);
  assert.equal(run('delete', ...profile, '--confirm').status, 0);
  assert.equal(JSON.parse(run('export', ...profile).stdout).games.length, 0);
});

test('only unstable reviews spend a second search and persistent uncertainty suppresses coaching', async () => {
  const calls = [];
  const search = async (_, __, d) => {
    calls.push(d);
    return [d-1,d].flatMap(n => [info(1, n === d ? 101 : 575, 'e2e4'), info(2, 0, 'f2f3')]
      .map(l => l.replace('depth 5','depth ' + n))).concat('bestmove e2e4');
  };
  const { report } = await analyze({ search }, replay('1. f3 0-1'), 'w', 5, empty);
  assert.deepEqual(calls, [5,7]);
  assert.equal(report.counts.uncertain,1);
  assert.deepEqual(report.lessons,[]);
});

test('a matching played continuation is marked as observed only up to the first divergence', async () => {
  const search = async () => [4,5].flatMap(n => [info(1,130,'e2e4'),info(2,0,'f2f3 e7e5 g2g4')]
    .map(l => l.replace('depth 5','depth ' + n))).concat('bestmove e2e4');
  const { report } = await analyze({ search }, replay('1. f3 e5 1/2-1/2'), 'w', 5, empty);
  assert.deepEqual(report.lessons[0].observed, ['f3','e5']);
});

test('long mating variations need legal terminal evidence at two depths and never become cp losses', () => {
  const mate = value => ({ move:'e2e4', unit:'mate', value, endsInMate:true, san:['example'] });
  const cp = { move:'d2d4', unit:'cp', value:600 };
  const sample = (best,actual) => ({best,actual});
  const missed = sample(mate(2),cp);
  const study = matingStudy(missed,missed);
  assert.equal(study.mateIn,2);
  assert.equal(study.cpLoss,undefined);
  assert.equal(matingStudy(missed,sample(mate(3),cp)),null);
  assert.equal(matingStudy(missed,sample({...mate(2),endsInMate:false},cp)),null);
  for (const n of [2,3]) {
    const win = sample(mate(2),mate(n));
    assert.equal(matingStudy(win,win).kind,'success');
  }
  const danger = sample(cp,mate(-3));
  assert.equal(matingStudy(danger,danger).mateAgainst,3);
  const b = new Chess();
  b.move('f3');
  const line = info(1,0,'e7e5 g2g4 d8h4').replace('cp 0','mate 2');
  const row = compare([line, info(2,200,'d7d5')],b.fen(),'d7d5',5);
  assert.equal(row.best.endsInMate,true);
  assert.equal(compare([line.replace('mate 2','mate 3')],b.fen(),'e7e5',5).best.endsInMate,false);
});
