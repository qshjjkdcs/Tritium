import { positions } from './positions.mjs';
import { plan, progress, record, solves, state } from './curriculum.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';
import { practice } from './practice.mjs';
import { connect, compare } from './engine.mjs';
import { estimate, validate, profilePath } from './model.mjs';
import { analyze, summarize, replay, matingStudy } from './coach.mjs';
import { ANALYSIS_REQUEST_SCHEMA, ANALYSIS_RESULT_SCHEMA, parseEngineVersion,
  engineIdentity, createAnalysisRequest, validateAnalysisRequest, analysisRequestKey,
  analysisFingerprint, createAnalysisRecord, validateAnalysisRecord } from './analysis.mjs';
import { searchWithAnalysisCache, readCachedAnalysis, writeCachedAnalysis,
  analysisCachePath } from './analysis-cache.mjs';
import { defaultCompanionSettings, validateCompanionSettings, readCompanionSettings,
  writeCompanionSettings, companionLaunchArgs, companionOverlayPath, launchCompanion,
  COMPANION_SETTINGS_SCHEMA, LEGACY_COMPANION_SETTINGS_SCHEMA, CAPTURE_REGION_SCHEMA,
  validateCaptureRegion, validateCaptureSession, listCaptureSessions, deleteCaptureSession,
  readCaptureRegionFile, withCaptureSessionLock } from './companion.mjs';
import { encodePngRgba, decodePngRgba } from './png.mjs';
import { renderBoardPng } from './test-board-renderer.mjs';
import { detectBoard, recognizeCaptureSession, RECOGNITION_SCHEMA,
  RECOGNIZER_VERSION } from './recognition.mjs';
import { reconstructCaptureSession, RECONSTRUCTION_SCHEMA,
  RECONSTRUCTOR_VERSION, classifyTerminalPosition } from './reconstruction.mjs';
import { prepareCaptureReview, reviewCaptureSession, CAPTURE_REVIEW_SCHEMA,
  CAPTURE_REVIEWER_VERSION } from './capture-review.mjs';
import { startInterfaceServer, INTERFACE_STATUS_SCHEMA } from './interface.mjs';

const fool = '1. f3 e5 2. g4 Qh4# 0-1';
const empty = { games: [] };
const fake = { name: 'fixture', search: async () => [] };
const engine = process.env.TRITIUM;
const flags = { skip: !engine };
const info = (rank, cp, pv) => 'info depth 5 multipv ' + rank + ' score cp ' + cp + ' nodes 100 pv ' + pv;

test('analysis contract carries engine identity, request settings and provenance', () => {
  assert.equal(parseEngineVersion('Tritium 0.1.89'), '0.1.89');
  assert.equal(parseEngineVersion('fixture'), null);
  const engine = { name: 'Tritium 0.1.89', version: '0.1.89', multiPvLimit: 218 };
  assert.deepEqual(engineIdentity(engine), { name: 'Tritium 0.1.89', version: '0.1.89', multiPvLimit: 218 });
  assert.deepEqual(engineIdentity({ ...engine, binarySha256: 'a'.repeat(64) }),
    { name: 'Tritium 0.1.89', version: '0.1.89', multiPvLimit: 218, binarySha256: 'a'.repeat(64) });
  assert.deepEqual(engineIdentity({ ...engine, binarySha256: 'a'.repeat(64),
    modelSha256: 'b'.repeat(64), configSha256: 'c'.repeat(64) }),
  { name: 'Tritium 0.1.89', version: '0.1.89', multiPvLimit: 218, binarySha256: 'a'.repeat(64),
    modelSha256: 'b'.repeat(64), configSha256: 'c'.repeat(64) });
  const request = createAnalysisRequest({ position: 'startpos moves e2e4', depth: 8,
    multipv: 4, perspective: 'white' });
  assert.equal(request.schema, ANALYSIS_REQUEST_SCHEMA);
  assert.deepEqual(validateAnalysisRequest(request), request);
  assert.equal(analysisRequestKey(request).length, 64);
  assert.equal(analysisFingerprint(engine, request).length, 64);
  assert.notEqual(analysisRequestKey(request),
    analysisRequestKey(createAnalysisRequest({ position: 'startpos', depth: 8, multipv: 4 })));
  for (const bad of [
    { position: '', depth: 8 }, { position: 'startpos', depth: 0 },
    { position: 'startpos', depth: 8, multipv: 0 }, { position: 'startpos', depth: 8, perspective: 'red' }])
    assert.throws(() => createAnalysisRequest(bad));
  assert.throws(() => validateAnalysisRequest({ ...request, schema: 'wrong' }));
  assert.throws(() => createAnalysisRecord(engine, createAnalysisRequest({
    position: 'startpos', depth: 8, multipv: 400 }), []), /MultiPV/);
  const record = createAnalysisRecord(engine, request,
    ['info depth 8 multipv 1 score cp 12 pv e2e4', 'bestmove e2e4'], { analyzedAt: '2026-12-29T00:00:00Z' });
  assert.equal(record.schema, ANALYSIS_RESULT_SCHEMA);
  assert.equal(record.bestMove, 'e2e4');
  assert.equal(record.analyzedAt, '2026-12-29T00:00:00Z');
  assert.equal(validateAnalysisRecord(record), record);
  assert.throws(() => validateAnalysisRecord({ ...record, schema: 'old' }));
});

test('shared analysis cache reuses exact engine/request evidence without re-querying', async () => {
  const root = mkdtempSync(join(tmpdir(), 'deuterium-cache-'));
  try {
    let calls = 0;
    const engine = { name: 'Tritium 0.1.89', version: '0.1.89', multiPvLimit: 218,
      modelSha256: '1'.repeat(64),
      search: async () => { calls++; return ['info depth 8 multipv 1 score cp 12 pv e2e4', 'bestmove e2e4']; } };
    const request = createAnalysisRequest({ position: 'startpos', depth: 8, multipv: 1 });
    const first = await searchWithAnalysisCache(engine, request, { root });
    const second = await searchWithAnalysisCache(engine, request, { root });
    assert.equal(calls, 1);
    assert.deepEqual(second, first);
    assert.equal(first.bestMove, 'e2e4');
    assert.equal(analysisCachePath(engine, request, root).endsWith('.json'), true);
    assert.deepEqual(await readCachedAnalysis(engine, request, { root }), first);
    const other = createAnalysisRequest({ position: 'startpos', depth: 9, multipv: 1 });
    await searchWithAnalysisCache(engine, other, { root });
    assert.equal(calls, 2);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('analysis cache is bypassed without confirmed model identity and separates model changes', async () => {
  const root = mkdtempSync(join(tmpdir(), 'deuterium-cache-model-'));
  try {
    const request = createAnalysisRequest({ position: 'startpos', depth: 8, multipv: 1 });
    let unverifiedCalls = 0;
    const unverified = {
      name: 'Tritium 0.1.89', version: '0.1.89', multiPvLimit: 218,
      binarySha256: 'a'.repeat(64),
      search: async () => {
        unverifiedCalls++;
        return ['info depth 8 multipv 1 score cp 43 pv e2e4', 'bestmove e2e4'];
      },
    };
    const first = await searchWithAnalysisCache(unverified, request, { root });
    const second = await searchWithAnalysisCache(unverified, request, { root });
    assert.equal(unverifiedCalls, 2);
    assert.equal(first.bestMove, 'e2e4');
    assert.equal(second.bestMove, 'e2e4');
    assert.equal(await readCachedAnalysis(unverified, request, { root }), null);
    await assert.rejects(() => writeCachedAnalysis(unverified, request, first),
      /confirmed model identity/);
    assert.equal(existsSync(analysisCachePath(unverified, request, root)), false);

    let callsA = 0, callsB = 0;
    const engineA = {
      ...unverified, modelSha256: 'b'.repeat(64),
      search: async () => {
        callsA++;
        return ['info depth 8 multipv 1 score cp 43 pv e2e4', 'bestmove e2e4'];
      },
    };
    const engineB = {
      ...unverified, modelSha256: 'c'.repeat(64),
      search: async () => {
        callsB++;
        return ['info depth 8 multipv 1 score cp 0 pv e2e4', 'bestmove e2e4'];
      },
    };
    const a = await searchWithAnalysisCache(engineA, request, { root });
    assert.equal(callsA, 1);
    const aAgain = await searchWithAnalysisCache(engineA, request, { root });
    assert.equal(callsA, 1);
    assert.deepEqual(aAgain, a);
    assert.notEqual(analysisFingerprint(engineA, request), analysisFingerprint(engineB, request));
    assert.notEqual(analysisCachePath(engineA, request, root), analysisCachePath(engineB, request, root));
    const b = await searchWithAnalysisCache(engineB, request, { root });
    assert.equal(callsB, 1);
    assert.match(JSON.stringify(b), /cp 0/);
    assert.match(JSON.stringify(aAgain), /cp 43/);
    const bAgain = await searchWithAnalysisCache(engineB, request, { root });
    assert.equal(callsB, 1);
    assert.deepEqual(bAgain, b);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('compiled Tritium bypasses persistent cache while its effective model is unconfirmed', flags, async () => {
  const root = mkdtempSync(join(tmpdir(), 'deuterium-real-cache-'));
  try {
    const real = await connect(engine);
    try {
      assert.equal(real.modelSha256, undefined);
      let calls = 0;
      const wrapped = {
        ...real,
        async search(position, count, depth) {
          calls++;
          return real.search(position, count, depth);
        },
      };
      const request = createAnalysisRequest({ position: 'startpos', depth: 2, multipv: 1 });
      const first = await searchWithAnalysisCache(wrapped, request, { root });
      const second = await searchWithAnalysisCache(wrapped, request, { root });
      assert.equal(calls, 2);
      assert.equal(first.bestMove, second.bestMove);
      assert.deepEqual(readdirSync(root), []);
      assert.equal(await readCachedAnalysis(wrapped, request, { root }), null);
    } finally { real.close(); }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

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

test('coach analysis reuses the shared cache when a cache root is supplied', async () => {
  const root = mkdtempSync(join(tmpdir(), 'deuterium-coach-cache-'));
  try {
    let calls = 0;
    const search = async (_, __, d) => {
      calls++;
      return [d-1,d].flatMap(n => [info(1, n === d ? 101 : 575, 'e2e4'), info(2, 0, 'f2f3')]
        .map(l => l.replace('depth 5','depth ' + n))).concat('bestmove e2e4');
    };
    const engine = { name: 'Tritium 0.1.89', version: '0.1.89', multiPvLimit: 218,
      modelSha256: '2'.repeat(64), search };
    await analyze(engine, replay('1. f3 0-1'), 'w', 5, empty, false, { cacheRoot: root });
    assert.equal(calls, 2);
    await analyze(engine, replay('1. f3 0-1'), 'w', 5, empty, false, { cacheRoot: root });
    assert.equal(calls, 2);
  } finally { rmSync(root, { recursive: true, force: true }); }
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

test('CLI keeps player storage off without consent and supports consent, duplicate suppression, export and deletion', flags, t => {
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
  assert.equal(existsSync(join(home,'.deuterium','v1','player-test.json')), false);
  assert.equal(existsSync(join(home,'.deuterium','v1','player-test.json.lock')), false);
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


test('the exercise bank has distinct legal positions, valid solutions and distractors', () => {
  assert.equal(new Set(positions.map(p => p.fen)).size, positions.length);
  assert.equal(new Set(positions.map(p => p.id)).size, positions.length);
  for (const p of positions) {
    const b = new Chess(p.fen);
    assert.ok(!b.isGameOver());
    assert.ok(!b.isAttacked(b.findPiece({type:'k',color:b.turn()==='w'?'b':'w'})[0], b.turn()));
    const legal = b.moves({verbose:true});
    const answers = legal.filter(m => solves(p,m));
    assert.ok(answers.length > 0 && answers.length < legal.length, p.id);
    if (p.id === 'promotion') assert.deepEqual(answers.map(m => m.promotion).sort(), ['q','r']);
  }
});

const noHistory = {schema:1, games:[]};
function attempt(profile,day,results) {
  const { session, lessons } = plan(profile,day);
  return { schema:1, session, attempts:results.map((result,i) => {
    const lesson = lessons[i];
    const move = new Chess(lesson.fen).moves({verbose:true}).find(m => solves(lesson,m) === (result === 'pass'));
    return {id:lesson.id,move:result === 'assisted' ? null : move.lan,assisted:result === 'assisted'};
  }) };
}

test('same-day cap, spaced recall, no eager reviews and recovery after misses', () => {
  const first = attempt(noHistory,10,['pass','miss','assisted']);
  const p = record(noHistory,first,10);
  assert.deepEqual(p.drills.map(e=>e.result),['pass','miss','assisted']);
  assert.deepEqual(p.games,[]);
  assert.equal(plan(p,10).lessons.length,0);
  assert.equal(plan(p,10).next,11);
  const next = plan(p,11).lessons;
  assert.deepEqual(next.map(l=>l.review),[true,true,false]);
  assert.ok(!next.some(l=>l.id === p.drills[0].id));
  const p2 = record(p,attempt(p,11,['pass','pass']),11);
  assert.equal(state(p2.drills,p.drills[1].id).due,14);
  assert.equal(progress(p2.drills).find(s=>s.topic==='defend').repeat.pass,1);
  assert.equal(progress(p2.drills).find(s=>s.topic==='defend').fresh.miss,1);
  assert.equal(state([...p2.drills,{id:'window',day:14,result:'miss'}],'window').due,15);
});

test('game evidence prioritizes a weak topic and user attempts cannot submit a grade', () => {
  const p = {games:[1,2,3].map(() => ({evidence:{defend:1,finish:0}}))};
  assert.equal(plan(p,20).lessons[0].topic,'defend');
  const data = attempt(p,20,['miss']);
  data.attempts[0].result='pass';
  assert.equal(record(p,data,20).drills[0].result,'miss');
});

test('replays, invalid moves, wrong learner and inconsistent history fail closed', () => {
  const input = attempt(noHistory,50,['pass']);
  const saved = record(noHistory,input,50);
  assert.throws(()=>record(saved,input,50));
  assert.throws(()=>record(noHistory,input,51));
  assert.throws(()=>record(noHistory,input,50,'other'));
  assert.throws(()=>validate({...saved,drills:saved.drills.concat(saved.drills)}));
  for (const move of ['a1a9',null,undefined]) {
    const invalid = structuredClone(input);
    invalid.attempts[0].move=move;
    assert.throws(()=>record(noHistory,invalid,50));
  }
  input.attempts.push(input.attempts[0]);
  assert.throws(()=>record(noHistory,input,50));
});

test('study bank cycles through new exercises and reaches longer review intervals', () => {
  let p=noHistory;
  for (let d=100;d<160;d++) {
    const list=plan(p,d).lessons;
    if (list.length) p=record(p,attempt(p,d,list.map(()=>'pass')),d);
  }
  assert.equal(new Set(p.drills.map(e=>e.id)).size, positions.length);
  for (const pos of positions) assert.ok(state(p.drills,pos.id).level>=3);
  validate(p);
});

test('CLI drill results require consent and are independent of the game profile', t => {
  const home = mkdtempSync(join(tmpdir(), 'deuterium-drill-'));
  t.after(() => rmSync(home, { recursive:true, force:true }));
  const run = (...args) => spawnSync(process.execPath, ['cli.mjs', ...args], {
    env: { ...process.env, HOME:home, USERPROFILE:home }, encoding:'utf8', timeout:10000
  });
  const html = join(home, 'set.html');
  const file = join(home, 'result.json');
  const profile = ['--profile','alice'];
  const consent = [...profile,'--consent'];
  assert.equal(run('drill','--html',html,...profile).status,1);
  assert.equal(run('drill','--html',html,...consent).status,0);
  const data = plan(noHistory,undefined,'alice');
  const attempts = attempt(noHistory,data.day,['pass','miss','assisted']).attempts;
  writeFileSync(file,JSON.stringify({schema:1,session:data.session,attempts}));
  assert.equal(run('record',file,...profile).status,1);
  assert.equal(run('record',file,...consent).status,0);
  assert.equal(run('record',file,...consent).status,1);
  assert.equal(run('drill','--html',html,'--full',...consent).status,1);
  const saved = JSON.parse(run('export',...profile).stdout);
  assert.deepEqual(saved.games,[]);
  assert.deepEqual(saved.drills.map(e=>e.result),['pass','miss','assisted']);
  assert.equal(run('delete',...profile,'--confirm').status,0);
  assert.equal(JSON.parse(run('export',...profile).stdout).drills,undefined);
});

test('web-sourced drills carry provenance and are finish/defend', () => {
  const web = positions.filter(p => p.id.startsWith('web-'));
  assert.equal(web.length, 18);
  assert.equal(web.filter(p => p.topic === 'finish').length, 12);
  assert.equal(web.filter(p => p.topic === 'defend').length, 6);
  for (const p of web) {
    assert.equal(p.source, 'lichess-puzzle-db');
    assert.equal(p.license, 'CC0');
    assert.ok(p.topic === 'finish' || p.topic === 'defend');
    assert.ok(Number.isInteger(p.rating) && p.rating <= 1200);
  }
});

test('profiles with core-only drill evidence stay valid after web drills were added', () => {
  assert.doesNotThrow(() => validate({ schema: 1, games: [], drills: [
    { id: 'corridor', day: 1, result: 'pass' }, { id: 'window', day: 2, result: 'miss' } ] }));
  assert.throws(() => validate({ schema: 1, games: [], drills: [{ id: 'not-a-drill', day: 1, result: 'pass' }] }));
  const web = positions.find(p => p.id.startsWith('web-'));
  assert.doesNotThrow(() => validate({ schema: 1, games: [], drills: [{ id: web.id, day: 1, result: 'pass' }] }));
});

function writeCaptureFixture(root, id, overrides = {}) {
  const startedAtUtc = overrides.startedAtUtc ?? '2026-12-30T12:00:00.000Z';
  const manifest = {
    schema: 'deuterium-capture-session-v1',
    id,
    status: 'complete',
    startedAtUtc,
    endedAtUtc: new Date(Date.parse(startedAtUtc) + 5000).toISOString(),
    region: { x: 100, y: 120, width: 640, height: 480 },
    intervalMs: 1000,
    frameCount: 0,
    sampleCount: 0,
    framesFile: 'frames.jsonl',
    source: 'local-screen-region',
    analysis: 'not-run',
    failure: null,
    ...overrides,
  };
  const directory = join(root, id);
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, 'session.json'), JSON.stringify(manifest, null, 2) + '\n');
  return { directory, manifest };
}

test('companion settings are opt-in, private and round-trip through an atomic file', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'deuterium-companion-'));
  try {
    const path = join(dir, 'v1', 'companion.json');
    const defaults = defaultCompanionSettings();
    assert.deepEqual(await readCompanionSettings(path), defaults);
    const settings = { ...defaults, enabled: true, asset: join(dir, 'pet.png'), monitor: 2,
      x: -40, y: 120, opacity: 0.85, scale: 1.5,
      captureRect: { x: -1920, y: 120, width: 640, height: 480 }, captureIntervalMs: 750 };
    assert.equal(validateCompanionSettings(settings), settings);
    await writeCompanionSettings(settings, path);
    assert.deepEqual(await readCompanionSettings(path), settings);
    assert.match(readFileSync(path, 'utf8'), /deuterium-companion-settings-v2/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('legacy companion settings migrate forward without enabling capture', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'deuterium-companion-legacy-'));
  try {
    const path = join(dir, 'companion.json');
    const legacy = { schema: LEGACY_COMPANION_SETTINGS_SCHEMA, enabled: true, asset: null,
      monitor: 2, x: null, y: null, opacity: 0.8, scale: 1.25 };
    writeFileSync(path, JSON.stringify(legacy));
    const migrated = await readCompanionSettings(path);
    assert.deepEqual(migrated, { ...legacy, schema: COMPANION_SETTINGS_SCHEMA,
      captureRect: null, captureIntervalMs: 1000 });
    assert.throws(() => validateCompanionSettings(legacy));
    writeFileSync(path, JSON.stringify({ ...legacy, extra: true }));
    await assert.rejects(() => readCompanionSettings(path), /Unsupported companion settings/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('companion validation rejects malformed settings, regions and launch arguments', async () => {
  const defaults = defaultCompanionSettings();
  for (const bad of [
    { ...defaults, schema: 'old' }, { ...defaults, enabled: 'yes' },
    { ...defaults, asset: '' }, { ...defaults, monitor: 0 }, { ...defaults, monitor: 1.5 },
    { ...defaults, x: 1.5 }, { ...defaults, opacity: 1.1 }, { ...defaults, scale: 0.05 },
    { ...defaults, captureIntervalMs: 249 }, { ...defaults, captureIntervalMs: 10001 },
    { ...defaults, captureIntervalMs: 1000.5 },
    { ...defaults, captureRect: { x: 0, y: 0, width: 31, height: 100 } },
    { ...defaults, captureRect: { x: 0, y: 0, width: 100, height: 31 } },
    { ...defaults, captureRect: { x: 0, y: 0, width: 16385, height: 32 } },
    { ...defaults, captureRect: { x: 0, y: 0, width: 100, height: 100, extra: 1 } },
    { ...defaults, captureRect: { x: 0.5, y: 0, width: 100, height: 100 } },
    { ...defaults, extra: true }, (({ x, ...rest }) => rest)(defaults),
  ]) assert.throws(() => validateCompanionSettings(bad));
  assert.throws(() => validateCaptureRegion({ x: 0, y: 0, width: 32, height: 32, color: 'red' }));
  assert.throws(() => validateCaptureRegion({ x: 1000001, y: 0, width: 32, height: 32 }));
  const settings = { ...defaults, enabled: true, asset: 'pet.png', monitor: 2, x: -40, y: 120,
    opacity: 0.85, scale: 1.5, captureRect: { x: 10, y: 20, width: 640, height: 480 },
    captureIntervalMs: 500 };
  assert.deepEqual(companionLaunchArgs(settings, { captureRoot: 'C:\\captures' }),
    ['--asset', 'pet.png', '--monitor', '2', '--x', '-40', '--y', '120',
      '--opacity', '0.85', '--scale', '1.5', '--capture-root', 'C:\\captures',
      '--capture-interval-ms', '500', '--capture-rect', '10,20,640,480']);
  assert.deepEqual(companionLaunchArgs(defaults, { captureRoot: 'C:\\captures' }),
    ['--opacity', '1', '--capture-root', 'C:\\captures', '--capture-interval-ms', '1000']);
  await assert.rejects(() => launchCompanion(defaults), /disabled/);
});

test('capture region files use a strict local contract without copying pixels',
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'deuterium-region-'));
    try {
      const path = join(dir, 'region.json');
      const region = { x: -20, y: 30, width: 64, height: 48 };
      writeFileSync(path, JSON.stringify({ schema: CAPTURE_REGION_SCHEMA, ...region }));
      assert.deepEqual(await readCaptureRegionFile(path), region);
      writeFileSync(path, JSON.stringify({ schema: CAPTURE_REGION_SCHEMA, ...region, extra: 1 }));
      await assert.rejects(() => readCaptureRegionFile(path), /Unsupported capture region/);
      writeFileSync(path, JSON.stringify({ schema: CAPTURE_REGION_SCHEMA,
        x: 0, y: 0, width: 16, height: 16 }));
      await assert.rejects(() => readCaptureRegionFile(path), /at least/);
      rmSync(path);
      await assert.rejects(() => readCaptureRegionFile(path), /not created/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

test('capture session manifests reject incomplete or inconsistent evidence', () => {
  const base = {
    schema: 'deuterium-capture-session-v1',
    id: 'capture-20261230T120000Z-a1b2c3d4',
    status: 'complete',
    startedAtUtc: '2026-12-30T12:00:00.000Z',
    endedAtUtc: '2026-12-30T12:00:05.000Z',
    region: { x: 100, y: 120, width: 640, height: 480 },
    intervalMs: 1000,
    frameCount: 1,
    sampleCount: 2,
    framesFile: 'frames.jsonl',
    source: 'local-screen-region',
    analysis: 'not-run',
    failure: null,
  };
  assert.equal(validateCaptureSession(base), base);
  assert.equal(validateCaptureSession({ ...base, status: 'recording', endedAtUtc: null }).status,
    'recording');
  for (const bad of [
    { ...base, schema: 'old' }, { ...base, id: '../escape' },
    { ...base, status: 'unknown' }, { ...base, startedAtUtc: 'yesterday' },
    { ...base, endedAtUtc: '2026-12-30T11:59:59.999Z' },
    { ...base, intervalMs: 100 }, { ...base, frameCount: 3 },
    { ...base, framesFile: '../frames.jsonl' }, { ...base, source: 'network' },
    { ...base, analysis: 'done' }, { ...base, failure: 'unexpected' },
    { ...base, status: 'failed' },
    { ...base, status: 'failed', failure: ' ' },
    { ...base, status: 'recording' },
    { ...base, extra: true },
  ]) assert.throws(() => validateCaptureSession(bad));
});

test('capture sessions are listed newest-first and deleted only by exact confirmed id', async () => {
  const root = mkdtempSync(join(tmpdir(), 'deuterium-captures-'));
  try {
    const newer = 'capture-20261230T130000Z-a1b2c3d4';
    const older = 'capture-20261230T120000Z-d4c3b2a1';
    writeCaptureFixture(root, older, { startedAtUtc: '2026-12-30T12:00:00.000Z' });
    writeCaptureFixture(root, newer, { startedAtUtc: '2026-12-30T13:00:00.000Z' });
    mkdirSync(join(root, 'not-a-capture'));
    const sessions = await listCaptureSessions({ root });
    assert.deepEqual(sessions.map(s => s.id), [newer, older]);
    await assert.rejects(() => deleteCaptureSession('../' + newer, { root }), /Invalid capture session id/);
    assert.deepEqual(await deleteCaptureSession(newer, { root }), { id: newer, deleted: true });
    assert.equal(existsSync(join(root, newer)), false);
    assert.equal(existsSync(join(root, older)), true);
    assert.deepEqual((await listCaptureSessions({ root })).map(s => s.id), [older]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('companion CLI defaults off, saves enable options and refuses disabled run', () => {
  const home = mkdtempSync(join(tmpdir(), 'deuterium-companion-home-'));
  try {
    const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
    const env = { ...process.env, USERPROFILE: home, HOME: home };
    const run = (...args) => spawnSync(process.execPath, [cli, 'companion', ...args],
      { encoding: 'utf8', timeout: 30000, env });
    const status = run('status');
    assert.equal(status.status, 0, status.stderr);
    const initial = JSON.parse(status.stdout);
    assert.equal(initial.enabled, false);
    assert.equal(initial.schema, COMPANION_SETTINGS_SCHEMA);
    assert.equal(initial.captureRect, null);
    assert.equal(initial.captureIntervalMs, 1000);
    assert.ok(initial.captureRoot.endsWith(join('.deuterium', 'v1', 'companion-captures')));
    const refused = run('run');
    assert.notEqual(refused.status, 0);
    assert.match(refused.stderr, /disabled/);
    const enabled = run('enable', '--x', '12', '--y', '34', '--monitor', '1',
      '--opacity', '0.85', '--scale', '1.5', '--capture-interval-ms', '500');
    assert.equal(enabled.status, 0, enabled.stderr);
    const saved = JSON.parse(enabled.stdout);
    assert.equal(saved.enabled, true);
    assert.equal(saved.x, 12);
    assert.equal(saved.y, 34);
    assert.equal(saved.monitor, 1);
    assert.equal(saved.opacity, 0.85);
    assert.equal(saved.scale, 1.5);
    assert.equal(saved.captureIntervalMs, 500);
    const disabled = run('disable');
    assert.equal(disabled.status, 0, disabled.stderr);
    assert.equal(JSON.parse(disabled.stdout).enabled, false);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('companion CLI lists captures and requires --confirm before deletion', () => {
  const home = mkdtempSync(join(tmpdir(), 'deuterium-companion-cli-captures-'));
  try {
    const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
    const env = { ...process.env, USERPROFILE: home, HOME: home };
    const run = (...args) => spawnSync(process.execPath, [cli, 'companion', ...args],
      { encoding: 'utf8', timeout: 30000, env });
    const root = join(home, '.deuterium', 'v1', 'companion-captures');
    const id = 'capture-20261230T140000Z-a1b2c3d4';
    writeCaptureFixture(root, id);
    const listed = run('captures');
    assert.equal(listed.status, 0, listed.stderr);
    assert.deepEqual(JSON.parse(listed.stdout).map(s => s.id), [id]);
    const refused = run('delete-capture', id);
    assert.notEqual(refused.status, 0);
    assert.match(refused.stderr, /requires --confirm/);
    assert.equal(existsSync(join(root, id)), true);
    const deleted = run('delete-capture', id, '--confirm');
    assert.equal(deleted.status, 0, deleted.stderr);
    assert.deepEqual(JSON.parse(deleted.stdout), { id, deleted: true });
    assert.equal(existsSync(join(root, id)), false);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('companion overlay renders placeholder and custom assets without opening a window',
  { skip: process.platform !== 'win32' || !existsSync(companionOverlayPath()) }, () => {
    const dir = mkdtempSync(join(tmpdir(), 'deuterium-overlay-'));
    try {
      const overlay = companionOverlayPath();
      const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const placeholder = join(dir, 'placeholder.png');
      let result = spawnSync(overlay, ['--self-test', placeholder], { encoding: 'utf8', timeout: 30000 });
      assert.equal(result.status, 0, result.stderr);
      const placeholderBytes = readFileSync(placeholder);
      assert.ok(placeholderBytes.subarray(0, 8).equals(pngMagic));
      const custom = join(dir, 'custom.png');
      result = spawnSync(overlay, ['--asset', placeholder, '--self-test', custom],
        { encoding: 'utf8', timeout: 30000 });
      assert.equal(result.status, 0, result.stderr);
      assert.ok(readFileSync(custom).subarray(0, 8).equals(pngMagic));
      const missing = join(dir, 'missing.png');
      result = spawnSync(overlay, ['--asset', join(dir, 'absent.png'), '--self-test', missing],
        { encoding: 'utf8', timeout: 30000 });
      assert.notEqual(result.status, 0);
      assert.equal(existsSync(missing), false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

test('native capture self-test produces valid deduplicated local session evidence',
  { skip: process.platform !== 'win32' || !existsSync(companionOverlayPath()) }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'deuterium-capture-native-'));
    try {
      const root = join(dir, 'captures');
      const result = spawnSync(companionOverlayPath(), ['--capture-self-test', root],
        { encoding: 'utf8', timeout: 30000 });
      assert.equal(result.status, 0, result.stderr);
      const sessions = await listCaptureSessions({ root });
      assert.equal(sessions.length, 1);
      const session = sessions[0];
      assert.equal(validateCaptureSession(session), session);
      assert.equal(session.status, 'complete');
      assert.equal(session.source, 'synthetic-self-test');
      assert.equal(session.analysis, 'not-run');
      assert.equal(session.frameCount, 2);
      assert.equal(session.sampleCount, 4);
      assert.deepEqual(session.region, { x: 0, y: 0, width: 96, height: 64 });
      const sessionDir = join(root, session.id);
      const lines = readFileSync(join(sessionDir, 'frames.jsonl'), 'utf8').trim().split(/\r?\n/).map(JSON.parse);
      assert.equal(lines.length, 4);
      assert.deepEqual(lines.map(line => line.sample), [1, 2, 3, 4]);
      assert.deepEqual(lines.map(line => line.file), ['frame-000001.png', null, 'frame-000002.png', null]);
      const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      for (const name of ['frame-000001.png', 'frame-000002.png'])
        assert.ok(readFileSync(join(sessionDir, name)).subarray(0, 8).equals(pngMagic));
      const decoded = decodePngRgba(readFileSync(join(sessionDir, 'frame-000001.png')));
      assert.equal(decoded.width, 96);
      assert.equal(decoded.height, 64);
      assert.equal(decoded.data.length, 96 * 64 * 4);
      assert.equal(existsSync(join(sessionDir, 'frame-000003.png')), false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

function renderGameFrames(moves, options) {
  const game = new Chess();
  const frames = [renderBoardPng(game, options)];
  const placements = [game.fen().split(' ')[0]];
  for (const move of moves) {
    game.move(move);
    frames.push(renderBoardPng(game, options));
    placements.push(game.fen().split(' ')[0]);
  }
  return { frames, placements };
}

function writeRecognitionSession(root, id, entries, options = {}) {
  const first = entries.find(entry => entry !== null);
  if (!first) throw new Error('Recognition fixture needs at least one PNG');
  const width = first.readUInt32BE(16);
  const height = first.readUInt32BE(20);
  const directory = join(root, id);
  mkdirSync(directory, { recursive: true });
  const startedAtUtc = options.startedAtUtc ?? '2026-12-30T19:00:00.000Z';
  const startMs = Date.parse(startedAtUtc);
  const intervalMs = options.intervalMs ?? 1000;
  const lines = [];
  let saved = 0;
  for (let i = 0; i < entries.length; i++) {
    let file = null;
    if (entries[i] !== null) {
      saved++;
      file = 'frame-' + String(saved).padStart(6, '0') + '.png';
      writeFileSync(join(directory, file), entries[i]);
    }
    lines.push(JSON.stringify({
      sample: i + 1, file, offsetMs: i * intervalMs,
      atUtc: new Date(startMs + i * intervalMs).toISOString(),
    }));
  }
  writeFileSync(join(directory, 'frames.jsonl'), lines.join('\n') + '\n');
  const status = options.status ?? 'complete';
  const manifest = {
    schema: 'deuterium-capture-session-v1',
    id,
    status,
    startedAtUtc,
    endedAtUtc: status === 'recording'
      ? null : new Date(startMs + entries.length * intervalMs + 5000).toISOString(),
    region: {
      x: options.regionX ?? 0, y: options.regionY ?? 0, width, height,
    },
    intervalMs,
    frameCount: saved,
    sampleCount: entries.length,
    framesFile: 'frames.jsonl',
    source: 'local-screen-region',
    analysis: 'not-run',
    failure: null,
  };
  writeFileSync(join(directory, 'session.json'), JSON.stringify(manifest, null, 2) + '\n');
  return { directory, manifest };
}

function recognitionArtifactPath(directory) {
  return join(directory, 'derived', 'recognition-' + RECOGNIZER_VERSION + '.json');
}

test('PNG codec round-trips all scanline filters and rejects unsafe input', () => {
  const width = 9, height = 7;
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = (i * 17) % 256; rgba[i * 4 + 1] = (i * 29) % 256;
    rgba[i * 4 + 2] = (i * 43) % 256; rgba[i * 4 + 3] = 128 + (i % 128);
  }
  for (let filterType = 0; filterType <= 4; filterType++) {
    const png = encodePngRgba(width, height, rgba, { filterType });
    const decoded = decodePngRgba(png);
    assert.equal(decoded.width, width);
    assert.equal(decoded.height, height);
    assert.ok(decoded.data.equals(rgba));
  }
  const png = encodePngRgba(width, height, rgba);
  assert.throws(() => decodePngRgba(Buffer.from('not a png')), /Invalid PNG signature/);
  assert.throws(() => decodePngRgba(png.subarray(0, 20)), /Truncated PNG/);
  const trailing = Buffer.concat([png, Buffer.from([0])]);
  assert.throws(() => decodePngRgba(trailing), /after IEND/);
  const corrupt = Buffer.from(png);
  corrupt[corrupt.length - 1] ^= 1;
  assert.throws(() => decodePngRgba(corrupt), /CRC mismatch/);
});

test('board detection recovers geometry across themes, sizes, margins and grid styles', () => {
  const game = new Chess();
  const cases = [
    { orientation: 'w', style: 'classic', theme: 'brown', squareSize: 56, marginX: 64, marginY: 64, gridLines: true },
    { orientation: 'b', style: 'classic', theme: 'brown', squareSize: 56, marginX: 64, marginY: 64, gridLines: true },
    { orientation: 'w', style: 'alternate', theme: 'green', squareSize: 48, marginX: 96, marginY: 48, gridLines: false, borderWidth: 0 },
    { orientation: 'w', style: 'colored', theme: 'slate', squareSize: 32, marginX: 0, marginY: 0, gridLines: true, borderWidth: 0 },
    { orientation: 'b', style: 'alternate', theme: 'brown', squareSize: 64, marginX: 120, marginY: 120, gridLines: true, borderWidth: 0 },
    { orientation: 'w', style: 'classic', theme: 'green', squareSize: 40, marginX: 24, marginY: 80, gridLines: false, borderWidth: 0 },
  ];
  for (const options of cases) {
    const rendered = renderBoardPng(game, options);
    const detected = detectBoard(decodePngRgba(rendered.png));
    assert.equal(detected.x, options.marginX);
    assert.equal(detected.y, options.marginY);
    assert.equal(detected.squareSize, options.squareSize);
    assert.equal(detected.width, options.squareSize * 8);
    assert.equal(detected.height, options.squareSize * 8);
    assert.ok(detected.colorFraction >= 0.75);
    assert.ok(detected.contrast >= 25);
  }
  const blank = Buffer.alloc(256 * 256 * 4);
  for (let i = 0; i < blank.length; i += 4) {
    blank[i] = 92; blank[i + 1] = 94; blank[i + 2] = 98; blank[i + 3] = 255;
  }
  assert.throws(() => detectBoard(decodePngRgba(encodePngRgba(256, 256, blank))),
    /No chessboard-like grid/);
});

test('recognition tracks placements through castling, captures and promotions', async () => {
  const root = mkdtempSync(join(tmpdir(), 'deuterium-recognition-'));
  try {
    const castle = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'O-O'];
    // Use a legal promotion line as the longest sequence:
    // 1. a4 h5 2. a5 h4 3. a6 h3 4. axb7 hxg2 5. bxa8=Q gxh1=Q.
    const fullPromotion = ['a4', 'h5', 'a5', 'h4', 'a6', 'h3', 'axb7', 'hxg2', 'bxa8=Q', 'gxh1=Q'];
    const cases = [
      { orientation: 'w', style: 'classic', theme: 'brown', moves: castle,
        requested: 'auto', expectedOrientation: 'w', expectedSource: 'inferred' },
      { orientation: 'b', style: 'alternate', theme: 'green', moves: fullPromotion,
        requested: 'auto', expectedOrientation: 'b', expectedSource: 'inferred' },
      { orientation: 'w', style: 'colored', theme: 'slate', moves: fullPromotion,
        requested: 'w', expectedOrientation: 'w', expectedSource: 'explicit' },
    ];
    for (let index = 0; index < cases.length; index++) {
      const entry = cases[index];
      const rendered = renderGameFrames(entry.moves, {
        orientation: entry.orientation, style: entry.style, theme: entry.theme,
        squareSize: 56, marginX: 64, marginY: 64,
      });
      const id = 'capture-20261230T190000Z-a000000' + (index + 1);
      const regionX = 100 * (index + 1), regionY = 40;
      const fixture = writeRecognitionSession(root, id, rendered.frames.map(f => f.png),
        { regionX, regionY });
      const result = await recognizeCaptureSession(id, { root, orientation: entry.requested });
      assert.equal(result.schema, RECOGNITION_SCHEMA);
      assert.equal(result.recognizer, RECOGNIZER_VERSION);
      assert.equal(result.scope, 'piece-placement-only');
      assert.equal(result.calibration.orientation, entry.expectedOrientation);
      assert.equal(result.calibration.orientationSource, entry.expectedSource);
      assert.equal(result.calibration.templateCount, 32);
      assert.deepEqual(result.calibration.board.image,
        { x: 64, y: 64, squareSize: 56, width: 448, height: 448 });
      assert.deepEqual(result.calibration.board.screen,
        { x: regionX + 64, y: regionY + 64, width: 448, height: 448, squareSize: 56 });
      assert.deepEqual(result.frames.map(frame => frame.placement), rendered.placements);
      assert.ok(result.frames.every(frame => frame.status === 'recognized'));
      assert.equal(result.summary.recognizedFrames, rendered.placements.length);
      assert.equal(result.summary.uncertainFrames, 0);
      assert.equal(result.summary.sideToMove, null);
      for (const frame of result.frames) {
        assert.ok(frame.metrics.maxSquareError <= 0.075, JSON.stringify(frame.metrics));
        assert.ok(frame.metrics.minSquareMargin >= 0.012, JSON.stringify(frame.metrics));
        assert.deepEqual(frame.uncertainSquares, []);
      }
      assert.equal(result.outputPath, recognitionArtifactPath(fixture.directory));
      assert.equal(existsSync(result.outputPath), true);
      const { outputPath, ...storedInMemory } = result;
      assert.ok(outputPath);
      assert.deepEqual(JSON.parse(readFileSync(outputPath, 'utf8')), storedInMemory);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('companion recognize CLI writes versioned evidence without creating settings', () => {
  const home = mkdtempSync(join(tmpdir(), 'deuterium-recognition-cli-'));
  try {
    const root = join(home, '.deuterium', 'v1', 'companion-captures');
    const rendered = renderGameFrames(['e4', 'e5'], {
      orientation: 'w', style: 'classic', theme: 'brown',
      squareSize: 56, marginX: 64, marginY: 64,
    });
    const id = 'capture-20261230T193000Z-b0000001';
    const fixture = writeRecognitionSession(root, id, rendered.frames.map(f => f.png));
    const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
    const env = { ...process.env, USERPROFILE: home, HOME: home };
    const run = (...args) => spawnSync(process.execPath, [cli, 'companion', ...args],
      { encoding: 'utf8', timeout: 60000, env });
    const recognized = run('recognize', id, '--orientation', 'auto');
    assert.equal(recognized.status, 0, recognized.stderr);
    const output = JSON.parse(recognized.stdout);
    assert.equal(output.schema, RECOGNITION_SCHEMA);
    assert.deepEqual(output.frames.map(frame => frame.placement), rendered.placements);
    assert.equal(output.outputPath, recognitionArtifactPath(fixture.directory));
    assert.equal(existsSync(output.outputPath), true);
    assert.equal(existsSync(join(home, '.deuterium', 'v1', 'companion.json')), false);
    const invalid = run('recognize', id, '--orientation', 'sideways');
    assert.notEqual(invalid.status, 0);
    assert.match(invalid.stderr, /orientation must be auto, w or b/);
    const deleted = run('delete-capture', id, '--confirm');
    assert.equal(deleted.status, 0, deleted.stderr);
    assert.equal(existsSync(fixture.directory), false);
    assert.equal(existsSync(output.outputPath), false);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('recognition withholds uncertain squares and recovers when the square is clear', async () => {
  const root = mkdtempSync(join(tmpdir(), 'deuterium-recognition-uncertain-'));
  try {
    const rendered = renderGameFrames(['e4'], {
      orientation: 'w', style: 'classic', theme: 'brown',
      squareSize: 56, marginX: 64, marginY: 64,
    });
    const initial = rendered.frames[0].png;
    const afterE4 = rendered.frames[1];
    const altered = Buffer.from(afterE4.data);
    const cell = 56, boardX = 64, boardY = 64;
    for (let y = boardY + 3 * cell; y < boardY + 4 * cell; y++) {
      for (let x = boardX + 4 * cell; x < boardX + 5 * cell; x++) {
        const i = (y * afterE4.width + x) * 4;
        altered[i] = 250; altered[i + 1] = 235; altered[i + 2] = 60; altered[i + 3] = 255;
      }
    }
    const highlighted = encodePngRgba(afterE4.width, afterE4.height, altered);
    const id = 'capture-20261230T194500Z-c0000001';
    writeRecognitionSession(root, id,
      [initial, afterE4.png, null, highlighted, afterE4.png]);
    const result = await recognizeCaptureSession(id, { root });
    assert.deepEqual(result.frames.map(frame => frame.sample), [1, 2, 4, 5]);
    assert.equal(result.source.sampleCount, 5);
    assert.equal(result.summary.changedFrames, 4);
    assert.equal(result.summary.recognizedFrames, 3);
    assert.equal(result.summary.uncertainFrames, 1);
    assert.equal(result.summary.allChangedFramesRecognized, false);
    const uncertain = result.frames[2];
    assert.equal(uncertain.status, 'uncertain');
    assert.equal(uncertain.placement, null);
    assert.ok(uncertain.uncertainSquares.some(square => square.square === 'e5'));
    assert.ok(uncertain.uncertainSquares.every(square => square.reason));
    const recovered = result.frames[3];
    assert.equal(recovered.status, 'recognized');
    assert.equal(recovered.placement,
      'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('recognition refuses recording, non-initial and ambiguous sessions', async () => {
  const root = mkdtempSync(join(tmpdir(), 'deuterium-recognition-refusal-'));
  try {
    const style = { orientation: 'w', style: 'classic', theme: 'brown',
      squareSize: 56, marginX: 64, marginY: 64 };
    const initial = renderGameFrames([], style).frames[0].png;
    const recordingId = 'capture-20261230T200000Z-d0000001';
    const recording = writeRecognitionSession(root, recordingId, [initial], { status: 'recording' });
    await assert.rejects(() => recognizeCaptureSession(recordingId, { root }), /not complete/);
    assert.equal(existsSync(recognitionArtifactPath(recording.directory)), false);

    const moved = new Chess();
    moved.move('e4');
    const midgame = renderBoardPng(moved, style).png;
    const midgameId = 'capture-20261230T200000Z-d0000002';
    const midgameFixture = writeRecognitionSession(root, midgameId, [midgame]);
    await assert.rejects(() => recognizeCaptureSession(midgameId, { root }),
      /standard starting position/);
    assert.equal(existsSync(recognitionArtifactPath(midgameFixture.directory)), false);

    const colored = renderGameFrames([], { ...style, style: 'colored' }).frames[0].png;
    const coloredId = 'capture-20261230T200000Z-d0000003';
    const coloredFixture = writeRecognitionSession(root, coloredId, [colored]);
    await assert.rejects(() => recognizeCaptureSession(coloredId, { root }),
      /Could not determine board orientation/);
    assert.equal(existsSync(recognitionArtifactPath(coloredFixture.directory)), false);
    const explicit = await recognizeCaptureSession(coloredId, { root, orientation: 'w' });
    assert.equal(explicit.calibration.orientationSource, 'explicit');
    assert.equal(explicit.frames[0].placement,
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('recognition fails closed on missing or corrupt capture evidence', async () => {
  const root = mkdtempSync(join(tmpdir(), 'deuterium-recognition-evidence-'));
  try {
    const rendered = renderGameFrames(['e4'], {
      orientation: 'w', style: 'classic', theme: 'brown',
      squareSize: 56, marginX: 64, marginY: 64,
    });
    const missingId = 'capture-20261230T201500Z-e0000001';
    const missing = writeRecognitionSession(root, missingId, rendered.frames.map(f => f.png));
    rmSync(join(missing.directory, 'frame-000002.png'));
    await assert.rejects(() => recognizeCaptureSession(missingId, { root }),
      /Capture frame is missing: frame-000002\.png/);
    assert.equal(existsSync(recognitionArtifactPath(missing.directory)), false);

    const corruptId = 'capture-20261230T201500Z-e0000002';
    const corrupt = writeRecognitionSession(root, corruptId, rendered.frames.map(f => f.png));
    writeFileSync(join(corrupt.directory, 'frame-000001.png'), Buffer.from('not a PNG'));
    await assert.rejects(() => recognizeCaptureSession(corruptId, { root }),
      /Could not decode frame-000001\.png/);
    assert.equal(existsSync(recognitionArtifactPath(corrupt.directory)), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

function reconstructionPaths(directory) {
  return {
    json: join(directory, 'derived', 'reconstruction-' + RECONSTRUCTOR_VERSION + '.json'),
    pgn: join(directory, 'derived', 'reconstruction-' + RECONSTRUCTOR_VERSION + '.pgn'),
  };
}

async function recognizedFixture(root, id, moves, options = {}) {
  const rendered = renderGameFrames(moves, options.render ?? {
    orientation: 'w', style: 'classic', theme: 'brown',
    squareSize: 56, marginX: 64, marginY: 64,
  });
  const indices = options.indices ?? rendered.frames.map((_, index) => index);
  const fixture = writeRecognitionSession(root, id, indices.map(index => rendered.frames[index].png),
    options.session ?? {});
  const recognition = await recognizeCaptureSession(id, { root, orientation: options.orientation ?? 'auto' });
  return { rendered, fixture, recognition, recognitionPath: recognition.outputPath };
}

test('reconstruction verifies checkmate and emits a PGN accepted by the existing replay gate', async () => {
  const root = mkdtempSync(join(tmpdir(), 'deuterium-reconstruction-checkmate-'));
  try {
    const rendered = renderGameFrames(['f3', 'e5', 'g4', 'Qh4#'], {
      orientation: 'w', style: 'classic', theme: 'brown',
      squareSize: 56, marginX: 64, marginY: 64,
    });
    const id = 'capture-20261230T210000Z-f0000001';
    const entries = [...rendered.frames.map(frame => frame.png), rendered.frames.at(-1).png];
    const fixture = writeRecognitionSession(root, id, entries);
    await recognizeCaptureSession(id, { root });
    const result = await reconstructCaptureSession(id, { root });
    assert.equal(result.schema, RECONSTRUCTION_SCHEMA);
    assert.equal(result.reconstructor, RECONSTRUCTOR_VERSION);
    assert.equal(result.status, 'verified-complete');
    assert.deepEqual(result.completion, {
      verified: true,
      reason: 'checkmate',
      result: '0-1',
      evidence: {
        kind: 'automatic-terminal-board',
        frame: 'frame-000006.png', sample: 6, offsetMs: 5000,
      },
      policy: 'automatic-terminal-board-only',
    });
    assert.equal(result.reviewEligible, true);
    assert.equal(result.game.plyCount, 4);
    assert.deepEqual(result.game.moves.map(move => move.san), ['f3', 'e5', 'g4', 'Qh4#']);
    assert.deepEqual(result.game.moves.map(move => move.color), ['w', 'b', 'w', 'b']);
    assert.equal(result.game.moves[0].frame, 'frame-000002.png');
    assert.equal(result.game.moves[0].sample, 2);
    assert.equal(result.game.moves[0].offsetMs, 1000);
    assert.equal(result.game.moves[3].uci, 'd8h4');
    assert.equal(result.game.sideToMove, 'w');
    assert.equal(result.game.finalPlacement,
      'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR');
    assert.equal(result.game.finalFen,
      'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3');
    assert.equal(result.frames.savedFrames, 6);
    assert.equal(result.frames.duplicateStatesSkipped, 1);
    assert.equal(result.source.sessionId, id);
    assert.equal(result.source.recognition.recognizer, RECOGNIZER_VERSION);
    assert.match(result.pgn, /\[Event "Deuterium reconstructed game"\]/);
    assert.match(result.pgn, /\[White "\?"\]/);
    assert.match(result.pgn, /\[Result "0-1"\]/);
    assert.ok(result.pgn.trimEnd().endsWith('1. f3 e5 2. g4 Qh4# 0-1'));
    assert.equal(result.outputPath, reconstructionPaths(fixture.directory).json);
    assert.equal(result.pgnPath, reconstructionPaths(fixture.directory).pgn);
    assert.equal(existsSync(result.outputPath), true);
    assert.equal(existsSync(result.pgnPath), true);
    assert.equal(readFileSync(result.pgnPath, 'utf8'), result.pgn);
    const { outputPath, pgnPath, ...stored } = result;
    assert.ok(outputPath);
    assert.ok(pgnPath);
    assert.deepEqual(JSON.parse(readFileSync(result.outputPath, 'utf8')), stored);
    assert.doesNotThrow(() => replay(result.pgn));
    assert.equal(replay(result.pgn).length, 4);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('reconstruction verifies a stalemate draw and emits a review-parseable PGN', async () => {
  const root = mkdtempSync(join(tmpdir(), 'deuterium-reconstruction-stalemate-'));
  try {
    const moves = ['e3', 'a5', 'Qh5', 'Ra6', 'Qxa5', 'h5', 'Qxc7', 'Rah6', 'h4', 'f6',
      'Qxd7+', 'Kf7', 'Qxb7', 'Qd3', 'Qxb8', 'Qh7', 'Qxc8', 'Kg6', 'Qe6'];
    const id = 'capture-20261230T210000Z-f0000002';
    const { fixture } = await recognizedFixture(root, id, moves);
    const result = await reconstructCaptureSession(id, { root });
    assert.equal(result.status, 'verified-complete');
    assert.equal(result.completion.verified, true);
    assert.equal(result.completion.reason, 'stalemate');
    assert.equal(result.completion.result, '1/2-1/2');
    assert.equal(result.completion.evidence.frame, 'frame-000020.png');
    assert.equal(result.reviewEligible, true);
    assert.equal(result.game.plyCount, 19);
    assert.equal(result.game.moves.at(-1).san, 'Qe6');
    assert.equal(result.game.sideToMove, 'b');
    assert.match(result.pgn, /\[Result "1\/2-1\/2"\]/);
    assert.ok(result.pgn.trimEnd().endsWith('10. Qe6 1/2-1/2'));
    assert.equal(result.pgnPath, reconstructionPaths(fixture.directory).pgn);
    assert.doesNotThrow(() => replay(result.pgn));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('reconstruction keeps an unfinished captured game review-locked', async () => {
  const root = mkdtempSync(join(tmpdir(), 'deuterium-reconstruction-unfinished-'));
  try {
    const id = 'capture-20261230T210000Z-f0000003';
    const { fixture } = await recognizedFixture(root, id, ['e4', 'e5']);
    const result = await reconstructCaptureSession(id, { root });
    assert.equal(result.status, 'reconstructed-unverified');
    assert.equal(result.completion.verified, false);
    assert.equal(result.completion.reason, 'no-proven-terminal');
    assert.equal(result.completion.result, null);
    assert.equal(result.completion.evidence, null);
    assert.equal(result.reviewEligible, false);
    assert.equal(result.game.plyCount, 2);
    assert.match(result.pgn, /\[Result "\*"\]/);
    assert.ok(result.pgn.trimEnd().endsWith('1. e4 e5 *'));
    assert.throws(() => replay(result.pgn), /completed standard PGN/);
    assert.equal(result.pgnPath, reconstructionPaths(fixture.directory).pgn);
    assert.equal(existsSync(result.pgnPath), true);
    assert.equal(existsSync(result.outputPath), true);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('reconstruction refuses missing, recording, uncertain and inconsistent evidence', async () => {
  const root = mkdtempSync(join(tmpdir(), 'deuterium-reconstruction-refusal-'));
  try {
    const style = { orientation: 'w', style: 'classic', theme: 'brown',
      squareSize: 56, marginX: 64, marginY: 64 };
    const initial = renderGameFrames([], style).frames[0].png;

    const missingId = 'capture-20261230T213000Z-10000001';
    const missing = writeRecognitionSession(root, missingId, [initial]);
    await assert.rejects(() => reconstructCaptureSession(missingId, { root }),
      /No recognition result found/);
    assert.equal(existsSync(reconstructionPaths(missing.directory).json), false);

    const recordingId = 'capture-20261230T213000Z-10000002';
    const recording = writeRecognitionSession(root, recordingId, [initial], { status: 'recording' });
    await assert.rejects(() => reconstructCaptureSession(recordingId, { root }), /not complete/);
    assert.equal(existsSync(reconstructionPaths(recording.directory).json), false);

    const rendered = renderGameFrames(['e4'], style);
    const altered = Buffer.from(rendered.frames[1].data);
    for (let y = 64 + 3 * 56; y < 64 + 4 * 56; y++) {
      for (let x = 64 + 4 * 56; x < 64 + 5 * 56; x++) {
        const i = (y * rendered.frames[1].width + x) * 4;
        altered[i] = 250; altered[i + 1] = 235; altered[i + 2] = 60; altered[i + 3] = 255;
      }
    }
    const obstructed = encodePngRgba(rendered.frames[1].width, rendered.frames[1].height, altered);
    const uncertainId = 'capture-20261230T213000Z-10000003';
    const uncertain = writeRecognitionSession(root, uncertainId,
      [rendered.frames[0].png, rendered.frames[1].png, obstructed]);
    await recognizeCaptureSession(uncertainId, { root });
    await assert.rejects(() => reconstructCaptureSession(uncertainId, { root }),
      /uncertain frame/);
    assert.equal(existsSync(reconstructionPaths(uncertain.directory).json), false);

    const gapId = 'capture-20261230T213000Z-10000004';
    const { fixture: gapFixture } = await recognizedFixture(root, gapId, ['e4', 'e5'],
      { indices: [0, 2], render: style });
    await assert.rejects(() => reconstructCaptureSession(gapId, { root }),
      /No legal move connects the recognized placements/);
    assert.equal(existsSync(reconstructionPaths(gapFixture.directory).json), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('companion reconstruct CLI exports PGN and preserves the completion gate', () => {
  const home = mkdtempSync(join(tmpdir(), 'deuterium-reconstruction-cli-'));
  try {
    const root = join(home, '.deuterium', 'v1', 'companion-captures');
    const rendered = renderGameFrames(['f3', 'e5', 'g4', 'Qh4#'], {
      orientation: 'w', style: 'classic', theme: 'brown',
      squareSize: 56, marginX: 64, marginY: 64,
    });
    const id = 'capture-20261230T214000Z-20000001';
    const fixture = writeRecognitionSession(root, id, rendered.frames.map(frame => frame.png));
    const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
    const env = { ...process.env, USERPROFILE: home, HOME: home };
    const run = (...args) => spawnSync(process.execPath, [cli, 'companion', ...args],
      { encoding: 'utf8', timeout: 60000, env });
    const recognized = run('recognize', id);
    assert.equal(recognized.status, 0, recognized.stderr);
    const exportPath = join(home, 'captured-mate.pgn');
    const reconstructed = run('reconstruct', id, '--pgn', exportPath);
    assert.equal(reconstructed.status, 0, reconstructed.stderr);
    const output = JSON.parse(reconstructed.stdout);
    assert.equal(output.schema, RECONSTRUCTION_SCHEMA);
    assert.equal(output.status, 'verified-complete');
    assert.equal(output.reviewEligible, true);
    assert.equal(output.pgnCopy, resolve(exportPath));
    assert.equal(readFileSync(exportPath, 'utf8'), output.pgn);
    assert.equal(existsSync(output.outputPath), true);
    assert.equal(existsSync(output.pgnPath), true);
    assert.equal(existsSync(join(home, '.deuterium', 'v1', 'companion.json')), false);
    assert.doesNotThrow(() => replay(readFileSync(exportPath, 'utf8')));
    const overwrite = run('reconstruct', id, '--pgn', exportPath);
    assert.notEqual(overwrite.status, 0);
    assert.equal(readFileSync(exportPath, 'utf8'), output.pgn);
    assert.equal(existsSync(output.pgnPath), true);
    assert.equal(fixture.manifest.status, 'complete');
  } finally { rmSync(home, { recursive: true, force: true }); }
});

function reviewArtifacts(directory) {
  try {
    return readdirSync(join(directory, 'derived')).filter(name => name.startsWith('review-'));
  } catch { return []; }
}

function embeddedHtmlReport(html) {
  const match = /const report = ([^\n]+);\r?\nconst \$ = id =>/.exec(html);
  if (!match) throw new Error('Could not locate embedded review data');
  return JSON.parse(match[1]);
}

test('review can expose all decision records without expanding the lesson summary', async () => {
  const summary = await analyze(fake, replay(fool), 'w', 5, empty, false);
  const withRecords = await analyze(fake, replay(fool), 'w', 5, empty, false, { includeRecords: true });
  assert.equal(summary.report.records, undefined);
  assert.equal(withRecords.report.records.length, 2);
  assert.deepEqual(withRecords.report.lessons, summary.report.lessons);
});

test('terminal completion policy distinguishes automatic endings from unproven draws', () => {
  assert.deepEqual(classifyTerminalPosition(
    'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3'),
  { reason: 'checkmate', result: '0-1' });
  assert.deepEqual(classifyTerminalPosition(
    '5bnr/4p1pq/4Qpkr/7p/7P/4P3/PPPP1PP1/RNB1KBNR b KQ - 2 10'),
  { reason: 'stalemate', result: '1/2-1/2' });
  assert.deepEqual(classifyTerminalPosition('8/8/8/8/8/8/4k3/6K1 w - - 0 1'),
    { reason: 'insufficient-material', result: '1/2-1/2' });
  assert.deepEqual(classifyTerminalPosition(new Chess().fen()),
    { reason: 'no-proven-terminal', result: null });
  assert.deepEqual(classifyTerminalPosition('4k3/8/8/8/8/8/4P3/4K3 w - - 100 60'),
    { reason: 'no-proven-terminal', result: null });
  assert.throws(() => classifyTerminalPosition(''), /FEN position is required/);
});

test('capture review stays locked before engine use unless completion is verified', async () => {
  const root = mkdtempSync(join(tmpdir(), 'deuterium-review-gate-'));
  try {
    const style = { orientation: 'w', style: 'classic', theme: 'brown',
      squareSize: 56, marginX: 64, marginY: 64 };
    const unlockedId = 'capture-20261230T220000Z-50000001';
    const { fixture } = await recognizedFixture(root, unlockedId, ['e4', 'e5'], { render: style });
    await reconstructCaptureSession(unlockedId, { root });
    await assert.rejects(() => prepareCaptureReview(unlockedId, { root }),
      /Review is locked/);
    let searches = 0;
    const engine = {
      name: 'Tritium 0.1.89', version: '0.1.89', multiPvLimit: 218,
      binarySha256: 'ab'.repeat(32),
      async search() { searches++; return []; },
    };
    await assert.rejects(() => reviewCaptureSession(engine, unlockedId, {
      root, side: 'w', depth: 5, cacheRoot: join(root, 'cache'),
    }), /Review is locked/);
    assert.equal(searches, 0);
    assert.deepEqual(reviewArtifacts(fixture.directory), []);

    const noReconstructionId = 'capture-20261230T220000Z-50000002';
    const noReconstruction = await recognizedFixture(root, noReconstructionId, ['e4'], { render: style });
    await assert.rejects(() => prepareCaptureReview(noReconstructionId, { root }),
      /No reconstruction result found/);
    assert.deepEqual(reviewArtifacts(noReconstruction.fixture.directory), []);

    const forgedId = 'capture-20261230T220000Z-50000003';
    await recognizedFixture(root, forgedId, ['e4', 'e5'], { render: style });
    const forgedReconstruction = await reconstructCaptureSession(forgedId, { root });
    const forgedPgn = forgedReconstruction.pgn.replaceAll('*', '1-0');
    const forged = JSON.parse(readFileSync(forgedReconstruction.outputPath, 'utf8'));
    forged.status = 'verified-complete';
    forged.reviewEligible = true;
    forged.completion = {
      verified: true, reason: 'checkmate', result: '1-0',
      evidence: { kind: 'automatic-terminal-board', frame: 'frame-000003.png', sample: 3, offsetMs: 2000 },
      policy: 'automatic-terminal-board-only',
    };
    forged.pgn = forgedPgn;
    writeFileSync(forgedReconstruction.outputPath, JSON.stringify(forged, null, 2) + '\n');
    writeFileSync(forgedReconstruction.pgnPath, forgedPgn);
    await assert.rejects(() => prepareCaptureReview(forgedId, { root }),
      /does not independently prove/);
    assert.deepEqual(reviewArtifacts(join(root, forgedId)), []);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('cached reconstruction must match current recognized frames and PGN before review', async () => {
  const root = mkdtempSync(join(tmpdir(), 'deuterium-review-frame-gate-'));
  try {
    const style = { orientation: 'w', style: 'classic', theme: 'brown',
      squareSize: 56, marginX: 64, marginY: 64 };
    let searches = 0;
    const fakeEngine = {
      name: 'Tritium 0.1.89', version: '0.1.89', multiPvLimit: 218,
      binarySha256: 'cd'.repeat(32),
      async search() { searches++; return []; },
    };
    const cases = [
      {
        id: 'capture-20261230T232000Z-a0000001', label: 'uncertain last frame',
        mutate: fixture => {
          const path = recognitionArtifactPath(fixture.directory);
          const recognition = JSON.parse(readFileSync(path, 'utf8'));
          const last = recognition.frames[recognition.frames.length - 1];
          last.status = 'uncertain';
          last.placement = null;
          last.uncertainSquares = [];
          writeFileSync(path, JSON.stringify(recognition, null, 2) + '\n');
        },
        error: /uncertain frame|current recognized frames/,
      },
      {
        id: 'capture-20261230T232000Z-a0000002', label: 'repeated nonterminal final placement',
        mutate: fixture => {
          const path = recognitionArtifactPath(fixture.directory);
          const recognition = JSON.parse(readFileSync(path, 'utf8'));
          const last = recognition.frames[recognition.frames.length - 1];
          const previous = recognition.frames[recognition.frames.length - 2];
          last.placement = previous.placement;
          writeFileSync(path, JSON.stringify(recognition, null, 2) + '\n');
        },
        error: /moves do not match|current recognized frames/,
      },
      {
        id: 'capture-20261230T232000Z-a0000003', label: 'different legal mate PGN',
        mutate: fixture => {
          const paths = reconstructionPaths(fixture.directory);
          const reconstruction = JSON.parse(readFileSync(paths.json, 'utf8'));
          assert.match(reconstruction.pgn, /1\. f3/);
          reconstruction.pgn = reconstruction.pgn.replace('1. f3', '1. f4');
          writeFileSync(paths.json, JSON.stringify(reconstruction, null, 2) + '\n');
          writeFileSync(paths.pgn, reconstruction.pgn);
        },
        error: /PGN does not match|replayed recognized frames/,
      },
    ];
    for (const entry of cases) {
      const { fixture } = await recognizedFixture(root, entry.id, ['f3', 'e5', 'g4', 'Qh4#'],
        { render: style });
      const valid = await reconstructCaptureSession(entry.id, { root });
      assert.equal(valid.status, 'verified-complete');
      entry.mutate(fixture);
      await assert.rejects(() => prepareCaptureReview(entry.id, { root }), entry.error, entry.label);
      searches = 0;
      await assert.rejects(() => reviewCaptureSession(fakeEngine, entry.id, {
        root, side: 'w', depth: 5, cacheRoot: join(root, 'cache-' + entry.id),
      }), entry.error, entry.label);
      assert.equal(searches, 0, entry.label);
      assert.deepEqual(reviewArtifacts(fixture.directory), [], entry.label);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('capture review records provenance, reuses its cache and preserves different analyses', async () => {
  const root = mkdtempSync(join(tmpdir(), 'deuterium-review-cache-'));
  try {
    const style = { orientation: 'w', style: 'classic', theme: 'brown',
      squareSize: 56, marginX: 64, marginY: 64 };
    const id = 'capture-20261230T221000Z-60000001';
    const { fixture } = await recognizedFixture(root, id,
      ['f3', 'e5', 'g4', 'Qh4#'], { render: style });
    const reconstruction = await reconstructCaptureSession(id, { root });
    assert.equal(reconstruction.completion.verified, true);
    const prepared = await prepareCaptureReview(id, { root });
    assert.equal(prepared.moves.length, 4);
    assert.deepEqual(prepared.terminal, { reason: 'checkmate', result: '0-1' });
    const calls = [];
    const identity = {
      name: 'Tritium 0.1.89', version: '0.1.89', multiPvLimit: 218,
      binarySha256: 'ab'.repeat(32), modelSha256: '3'.repeat(64),
    };
    const fakeEngine = {
      ...identity,
      async search(position, count, depth) {
        calls.push({ position, count, depth });
        return [];
      },
    };
    const cacheRoot = join(root, 'analysis-cache');
    const first = await reviewCaptureSession(fakeEngine, id, {
      root, side: 'w', depth: 5, full: true, cacheRoot,
    });
    assert.equal(calls.length, 2);
    assert.equal(first.review.schema, CAPTURE_REVIEW_SCHEMA);
    assert.equal(first.review.reviewer, CAPTURE_REVIEWER_VERSION);
    assert.match(first.review.reviewId, /^[a-f0-9]{16}$/);
    assert.deepEqual(first.review.engine, identity);
    assert.deepEqual(first.review.report.engineIdentity, identity);
    assert.equal(first.review.report.engine, identity.name);
    assert.equal(first.review.analysis.side, 'w');
    assert.equal(first.review.analysis.depth, 5);
    assert.equal(first.review.analysis.full, true);
    assert.equal(first.review.analysis.decisionRecords, true);
    assert.equal(first.review.analysis.cache, 'shared-local');
    assert.equal(first.review.analysis.requestSchema, ANALYSIS_REQUEST_SCHEMA);
    assert.equal(first.review.analysis.resultSchema, ANALYSIS_RESULT_SCHEMA);
    assert.equal(first.review.report.records.length, 2);
    assert.equal(first.review.report.counts.uncertain, 1);
    assert.equal(first.review.report.counts['allows-mate'], 1);
    assert.ok(first.review.report.lessons.some(lesson => lesson.kind === 'allows-mate'));
    assert.equal(first.review.source.sessionId, id);
    assert.deepEqual(first.review.source.completion, reconstruction.completion);
    assert.equal(first.review.source.pgn, reconstruction.pgn);
    assert.match(first.review.source.pgnSha256, /^[a-f0-9]{64}$/);
    assert.equal(first.review.source.recognition.recognizer, RECOGNIZER_VERSION);
    assert.equal(first.review.source.reconstruction.reconstructor, RECONSTRUCTOR_VERSION);
    assert.match(first.game.id, /^[a-f0-9]{64}$/);
    assert.equal(typeof first.game.evidence, 'object');
    assert.match(first.html, /"captureReview":\{"verified":true,"reason":"checkmate","result":"0-1"\}/);
    assert.match(first.html, /Verified capture ending: '/);
    assert.doesNotMatch(first.html, /<script src=|https?:/);
    const htmlReport = embeddedHtmlReport(first.html);
    assert.equal(htmlReport.records, undefined);
    assert.equal(htmlReport.captureGame.schema, 'deuterium-game-review-view-v1');
    assert.equal(htmlReport.captureGame.side, 'w');
    assert.equal(htmlReport.captureGame.result, '0-1');
    assert.equal(htmlReport.captureGame.reason, 'checkmate');
    assert.equal(htmlReport.captureGame.positions.length, 5);
    assert.equal(htmlReport.captureGame.positions[0].san, null);
    assert.equal(htmlReport.captureGame.positions[1].san, 'f3');
    assert.equal(htmlReport.captureGame.positions[4].san, 'Qh4#');
    assert.equal(htmlReport.captureGame.positions[4].fen, reconstruction.game.finalFen);
    assert.deepEqual(htmlReport.captureGame.marks.map(mark => [mark.ply, mark.kind]),
      [[1, 'uncertain'], [3, 'allows-mate']]);
    assert.match(htmlReport.captureGame.marks[1].detail, /Qh4#/);
    for (const id of ['gameReview', 'replayBoard', 'moveList', 'criticalList',
      'gamePlay', 'gameExpand'])
      assert.ok(first.html.includes('id="' + id + '"'), id);
    assert.equal(first.review.outputPath, join(fixture.directory, 'derived',
      'review-' + CAPTURE_REVIEWER_VERSION + '-' + first.review.reviewId + '.json'));
    assert.equal(first.review.htmlPath, join(fixture.directory, 'derived',
      'review-' + CAPTURE_REVIEWER_VERSION + '-' + first.review.reviewId + '.html'));
    assert.equal(existsSync(first.review.outputPath), true);
    assert.equal(existsSync(first.review.htmlPath), true);
    assert.equal(readFileSync(first.review.htmlPath, 'utf8'), first.html);
    const { outputPath, htmlPath, ...storedReview } = first.review;
    assert.ok(outputPath);
    assert.ok(htmlPath);
    assert.deepEqual(JSON.parse(readFileSync(outputPath, 'utf8')),
      JSON.parse(JSON.stringify(storedReview)));

    const second = await reviewCaptureSession(fakeEngine, id, {
      root, side: 'w', depth: 5, full: true, cacheRoot,
    });
    assert.equal(calls.length, 2);
    assert.equal(second.review.reviewId, first.review.reviewId);
    assert.deepEqual(second.review.report, first.review.report);
    const firstStored = readFileSync(second.review.outputPath, 'utf8');

    const third = await reviewCaptureSession(fakeEngine, id, {
      root, side: 'w', depth: 6, full: true, cacheRoot,
    });
    assert.equal(calls.length, 4);
    assert.notEqual(third.review.reviewId, first.review.reviewId);
    assert.equal(third.review.outputPath === first.review.outputPath, false);
    assert.equal(readFileSync(first.review.outputPath, 'utf8'), firstStored);
    assert.equal(existsSync(third.review.outputPath), true);
    assert.equal(existsSync(third.review.htmlPath), true);
    assert.deepEqual(third.review.report.engineIdentity, identity);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('personalized and unpersonalized capture reviews stay separate and preserve prior output', async () => {
  const root = mkdtempSync(join(tmpdir(), 'deuterium-review-personal-'));
  try {
    const style = { orientation: 'w', style: 'classic', theme: 'brown',
      squareSize: 56, marginX: 64, marginY: 64 };
    const id = 'capture-20261230T224500Z-61000001';
    await recognizedFixture(root, id, ['f3', 'e5', 'g4', 'Qh4#'], { render: style });
    await reconstructCaptureSession(id, { root });
    const calls = [];
    const identity = {
      name: 'Tritium 0.1.89', version: '0.1.89', multiPvLimit: 218,
      binarySha256: 'ab'.repeat(32), modelSha256: 'ef'.repeat(32),
    };
    const fakeEngine = {
      ...identity,
      async search(position, count, depth) {
        calls.push({ position, count, depth });
        return [];
      },
    };
    const cacheRoot = join(root, 'analysis-cache');
    const base = await reviewCaptureSession(fakeEngine, id, {
      root, side: 'w', depth: 5, full: false, cacheRoot,
    });
    assert.equal(base.review.analysis.personalization.mode, 'none');
    assert.equal(base.review.analysis.personalization.historyGames, 0);
    assert.equal(base.review.analysis.personalization.historySha256, null);
    assert.equal(calls.length, 2);
    const baseJson = readFileSync(base.review.outputPath, 'utf8');
    const baseHtml = readFileSync(base.review.htmlPath, 'utf8');
    assert.match(base.review.outputPath, /review-deuterium-capture-reviewer-v1-[a-f0-9]{16}\.json$/);
    assert.match(base.review.htmlPath, /review-deuterium-capture-reviewer-v1-[a-f0-9]{16}\.html$/);

    const history = [
      { id: base.game.id, evidence: { defend: 1 } },
      { id: '1'.repeat(64), evidence: { defend: 1 } },
      { id: '2'.repeat(64), evidence: { defend: 1 } },
      { id: '3'.repeat(64), evidence: { defend: 1 } },
    ];
    const personalized = await reviewCaptureSession(fakeEngine, id, {
      root, side: 'w', depth: 5, full: false, cacheRoot,
      profile: { schema: 1, games: history },
    });
    assert.equal(personalized.review.analysis.personalization.mode, 'profile-history');
    assert.equal(personalized.review.analysis.personalization.historyGames, 3);
    assert.match(personalized.review.analysis.personalization.historySha256, /^[a-f0-9]{64}$/);
    assert.notEqual(personalized.review.reviewId, base.review.reviewId);
    assert.notEqual(personalized.review.outputPath, base.review.outputPath);
    assert.notEqual(personalized.review.htmlPath, base.review.htmlPath);
    assert.equal(calls.length, 2);
    assert.equal(base.review.report.lessons[0].prior.games, 0);
    assert.equal(personalized.review.report.lessons[0].prior.games, 3);
    assert.equal(personalized.review.report.lessons[0].prior.repeated, true);
    assert.notEqual(personalized.html, baseHtml);
    assert.equal(readFileSync(base.review.outputPath, 'utf8'), baseJson);
    assert.equal(readFileSync(base.review.htmlPath, 'utf8'), baseHtml);
    const personalizedJson = readFileSync(personalized.review.outputPath, 'utf8');
    assert.equal(readFileSync(personalized.review.htmlPath, 'utf8'), personalized.html);
    assert.equal(personalizedJson.includes('historyGames": 3'), true);
    assert.equal(personalized.review.analysis.cache, 'shared-local');

    const again = await reviewCaptureSession(fakeEngine, id, {
      root, side: 'w', depth: 5, full: false, cacheRoot,
      profile: { schema: 1, games: history },
    });
    assert.equal(again.review.reviewId, personalized.review.reviewId);
    assert.equal(calls.length, 2);
    const againJson = readFileSync(again.review.outputPath, 'utf8');

    const changedHistory = [...history, { id: '4'.repeat(64), evidence: { defend: 1 } }];
    const changed = await reviewCaptureSession(fakeEngine, id, {
      root, side: 'w', depth: 5, full: false, cacheRoot,
      profile: { schema: 1, games: changedHistory },
    });
    assert.equal(changed.review.analysis.personalization.historyGames, 4);
    assert.notEqual(changed.review.reviewId, personalized.review.reviewId);
    assert.equal(readFileSync(personalized.review.outputPath, 'utf8'), againJson);
    assert.equal(readFileSync(base.review.outputPath, 'utf8'), baseJson);
    assert.equal(existsSync(changed.review.outputPath), true);
    assert.equal(existsSync(changed.review.htmlPath), true);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('capture review disables persistent cache when model identity is unconfirmed', async () => {
  const root = mkdtempSync(join(tmpdir(), 'deuterium-review-model-gate-'));
  try {
    const style = { orientation: 'w', style: 'classic', theme: 'brown',
      squareSize: 56, marginX: 64, marginY: 64 };
    const id = 'capture-20261230T225000Z-62000001';
    await recognizedFixture(root, id, ['f3', 'e5', 'g4', 'Qh4#'], { render: style });
    await reconstructCaptureSession(id, { root });
    let searches = 0;
    const engine = {
      name: 'Tritium 0.1.89', version: '0.1.89', multiPvLimit: 218,
      binarySha256: 'ab'.repeat(32),
      async search() { searches++; return []; },
    };
    const cacheRoot = join(root, 'analysis-cache');
    const first = await reviewCaptureSession(engine, id, {
      root, side: 'w', depth: 5, cacheRoot,
    });
    assert.equal(first.review.analysis.cache, 'disabled-unverified-model');
    assert.equal(searches, 2);
    await reviewCaptureSession(engine, id, { root, side: 'w', depth: 5, cacheRoot });
    assert.equal(searches, 4);
    assert.equal(existsSync(cacheRoot), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('companion review CLI blocks unlocked games before engine connection', async () => {
  const home = mkdtempSync(join(tmpdir(), 'deuterium-review-cli-gate-'));
  try {
    const root = join(home, '.deuterium', 'v1', 'companion-captures');
    const style = { orientation: 'w', style: 'classic', theme: 'brown',
      squareSize: 56, marginX: 64, marginY: 64 };
    const id = 'capture-20261230T222000Z-70000001';
    await recognizedFixture(root, id, ['e4', 'e5'], { render: style });
    await reconstructCaptureSession(id, { root });
    const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
    const env = { ...process.env, USERPROFILE: home, HOME: home };
    const run = (...args) => spawnSync(process.execPath, [cli, 'companion', ...args],
      { encoding: 'utf8', timeout: 30000, env });
    const locked = run('review', id, '--engine', join(home, 'absent-engine.exe'), '--side', 'w');
    assert.notEqual(locked.status, 0);
    assert.match(locked.stderr, /Review is locked/);
    assert.doesNotMatch(locked.stderr, /ENOENT|absent-engine|spawn/i);
    assert.equal(existsSync(join(home, '.deuterium', 'v1', 'companion.json')), false);
    const noConsent = run('review', id, '--engine', join(home, 'absent-engine.exe'), '--side', 'w',
      '--profile', 'learner1');
    assert.notEqual(noConsent.status, 0);
    assert.match(noConsent.stderr, /Personalization requires both --profile and --consent/);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('compiled Tritium reviews a verified capture and exports review HTML', flags, async () => {
  const home = mkdtempSync(join(tmpdir(), 'deuterium-review-cli-engine-'));
  try {
    const root = join(home, '.deuterium', 'v1', 'companion-captures');
    const style = { orientation: 'w', style: 'classic', theme: 'brown',
      squareSize: 56, marginX: 64, marginY: 64 };
    const id = 'capture-20261230T223000Z-80000001';
    await recognizedFixture(root, id, ['f3', 'e5', 'g4', 'Qh4#'], { render: style });
    await reconstructCaptureSession(id, { root });
    const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
    const env = { ...process.env, USERPROFILE: home, HOME: home };
    const htmlPath = join(home, 'captured-review.html');
    const result = spawnSync(process.execPath, [cli, 'companion', 'review', id,
      '--engine', resolve(engine), '--side', 'w', '--depth', '4',
      '--profile', 'learner1', '--consent', '--html', htmlPath],
    { encoding: 'utf8', timeout: 120000, env });
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    assert.equal(output.schema, CAPTURE_REVIEW_SCHEMA);
    assert.equal(output.source.completion.verified, true);
    assert.match(output.engine.binarySha256, /^[a-f0-9]{64}$/);
    assert.equal(output.report.engineIdentity.binarySha256, output.engine.binarySha256);
    assert.equal(output.profileStorage, 'saved');
    assert.equal(output.htmlCopy, resolve(htmlPath));
    assert.equal(readFileSync(htmlPath, 'utf8'), readFileSync(output.htmlPath, 'utf8'));
    assert.match(readFileSync(htmlPath, 'utf8'),
      /"captureReview":\{"verified":true,"reason":"checkmate","result":"0-1"\}/);
    assert.equal(existsSync(join(home, '.deuterium', 'v1', 'companion.json')), false);
    const profile = JSON.parse(readFileSync(join(home, '.deuterium', 'v1', 'player-learner1.json'), 'utf8'));
    assert.equal(profile.schema, 1);
    assert.equal(profile.games.length, 1);
    assert.match(profile.games[0].id, /^[a-f0-9]{64}$/);
    assert.doesNotMatch(readFileSync(join(home, '.deuterium', 'v1', 'player-learner1.json'), 'utf8'),
      /Qh4#|rnbqkbnr|"pgn"/);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

async function startTestInterface(t, options = {}) {
  const dir = options.dir ?? mkdtempSync(join(tmpdir(), 'deuterium-interface-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const instance = await startInterfaceServer({
    port: 0,
    settingsPath: options.settingsPath ?? join(dir, 'v1', 'companion.json'),
    captureRoot: options.captureRoot ?? join(dir, 'v1', 'companion-captures'),
    overlayPath: options.overlayPath ?? join(dir, 'missing-overlay.exe'),
    cacheRoot: options.cacheRoot ?? join(dir, 'analysis-cache'),
    resolveProfilePath: options.resolveProfilePath
      ?? (id => join(dir, 'v1', 'player-' + id + '.json')),
    ...options,
  });
  t.after(() => instance.close());
  const origin = instance.url.replace(/\/$/, '');
  const pageResponse = await fetch(origin + '/');
  const pageHtml = await pageResponse.text();
  const tokenMatch = /<meta name="deuterium-session" content="([A-Za-z0-9_-]{16,})">/.exec(pageHtml);
  assert.ok(tokenMatch, 'interface page must include a per-launch session token');
  const token = tokenMatch[1];
  const json = async response => ({ status: response.status, data: await response.json() });
  const headersFor = extra => {
    const headers = {
      'Content-Type': 'application/json', Origin: origin,
      'X-Deuterium-Session': token, ...extra,
    };
    for (const [key, value] of Object.entries(headers)) if (value === undefined) delete headers[key];
    return headers;
  };
  const client = {
    dir, instance, origin, token, pageHtml,
    get: async path => json(await fetch(origin + path)),
    post: async (path, body, headers) => json(await fetch(origin + path, {
      method: 'POST', headers: headersFor(headers), body: JSON.stringify(body),
    })),
  };
  return client;
}

test('unified companion interface serves a local-only accessible page with strict CSP', async t => {
  const client = await startTestInterface(t);
  const page = await fetch(client.origin + '/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /^text\/html/);
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
  const html = client.pageHtml;
  for (const id of ['companionHeading', 'capturesHeading', 'enableButton', 'disableButton',
    'saveSettings', 'selectRegion', 'clearRegion', 'runOverlay', 'captureList', 'message',
    'enabledState', 'regionState', 'asset', 'opacity', 'scale', 'captureIntervalMs',
    'monitor', 'x', 'y', 'launchNote', 'reviewPolicyNote'])
    assert.ok(html.includes('id="' + id + '"'), id);
  assert.match(html, /for="opacity"/);
  assert.match(html, /no active-game advice/i);
  assert.match(html, /Disabling the companion only changes future launches/);
  assert.match(html, /Recording stopped is separate from review eligible/);
  assert.doesNotMatch(html, /__DEUTERIUM_SESSION__/);
  assert.ok(html.includes('name="deuterium-session" content="' + client.token + '"'));
  assert.doesNotMatch(html, /https?:\/\//);
  for (const file of ['/interface.js', '/interface.css']) {
    const asset = await fetch(client.origin + file);
    assert.equal(asset.status, 200);
    assert.doesNotMatch(await asset.text(), /https?:\/\//);
  }
  assert.equal((await fetch(client.origin + '/missing')).status, 404);
  const { status, data } = await client.get('/api/status');
  assert.equal(status, 200);
  assert.equal(data.schema, INTERFACE_STATUS_SCHEMA);
  assert.equal(data.settings.enabled, false);
  assert.equal(data.overlayBuilt, false);
  assert.equal(data.engineConfigured, false);
  assert.deepEqual(data.captures, []);
  assert.deepEqual(data.privacy, { localOnly: true, uploads: false, activeGameAdvice: false, captureOptIn: true });
  assert.equal(JSON.stringify(data).includes(client.token), false);

  assert.equal((await client.post('/api/settings', { action: 'disable' },
    { Origin: 'http://example.org' })).status, 403);
  assert.equal((await client.post('/api/settings', { action: 'disable' },
    { 'Content-Type': 'text/plain' })).status, 403);
  assert.equal((await client.post('/api/settings', { action: 'disable' },
    { 'X-Deuterium-Session': undefined })).status, 403);
  assert.equal((await client.post('/api/settings', { action: 'disable' },
    { 'X-Deuterium-Session': 'wrong-session-token-value' })).status, 403);
  assert.equal((await client.post('/api/captures', { action: 'delete', id: 'capture-20261230T120000Z-a1b2c3d4', confirm: true },
    { 'X-Deuterium-Session': 'wrong-session-token-value' })).status, 403);
  const raw = await new Promise((resolvePromise, reject) => {
    const request = http.request({
      hostname: '127.0.0.1', port: client.instance.port, path: '/api/settings',
      method: 'POST', headers: { 'Content-Type': 'application/json' },
    }, response => {
      response.resume();
      response.on('end', () => resolvePromise(response.statusCode));
    });
    request.on('error', reject);
    request.end(JSON.stringify({ action: 'disable' }));
  });
  assert.equal(raw, 403);
  const badHost = await new Promise((resolvePromise, reject) => {
    const request = http.request({
      hostname: '127.0.0.1', port: client.instance.port, path: '/api/status',
      method: 'GET', headers: { Host: 'example.org:' + client.instance.port },
    }, response => {
      response.resume();
      response.on('end', () => resolvePromise(response.statusCode));
    });
    request.on('error', reject);
    request.end();
  });
  assert.equal(badHost, 403);
});

test('unified interface companion controls are opt-in and validate every change', async t => {
  const launches = [];
  let regionSelections = 0;
  const dir = mkdtempSync(join(tmpdir(), 'deuterium-interface-settings-'));
  const asset = join(dir, 'pet.png');
  writeFileSync(asset, 'not-a-real-image');
  const client = await startTestInterface(t, {
    dir,
    launchOverlay: async (settings, options) => {
      launches.push({ settings, options });
      return { pid: 4242, overlayPath: options.overlayPath };
    },
    selectRegion: async outputPath => {
      regionSelections++;
      writeFileSync(outputPath, JSON.stringify({ schema: CAPTURE_REGION_SCHEMA,
        x: -20, y: 30, width: 640, height: 480 }));
    },
  });
  const settingsPath = join(dir, 'v1', 'companion.json');
  const wrongToken = { 'X-Deuterium-Session': 'wrong-session-token-value' };
  let result = await client.post('/api/settings', { action: 'enable', consent: true, opacity: 0.8 }, wrongToken);
  assert.equal(result.status, 403);
  assert.equal(existsSync(settingsPath), false);
  result = await client.post('/api/settings', { action: 'select-region' }, wrongToken);
  assert.equal(result.status, 403);
  assert.equal(regionSelections, 0);
  result = await client.post('/api/settings', { action: 'run' }, wrongToken);
  assert.equal(result.status, 403);
  assert.equal(launches.length, 0);
  result = await client.post('/api/settings', { action: 'enable' });
  assert.equal(result.status, 400);
  assert.match(result.data.error, /consent/i);
  assert.equal(existsSync(settingsPath), false);

  for (const bad of [
    { action: 'enable', consent: true, opacity: 1.4 },
    { action: 'enable', consent: true, captureIntervalMs: 200 },
    { action: 'enable', consent: true, extra: 1 },
    { action: 'enable', consent: true, enabled: true },
    { action: 'enable', consent: true, asset: join(dir, 'missing.png') },
    { action: 'enable', consent: true, overlayPath: join(dir, 'evil-overlay.exe') },
  ]) {
    result = await client.post('/api/settings', bad);
    assert.ok(result.status >= 400 && result.status < 500, JSON.stringify(bad));
    assert.equal(existsSync(settingsPath), false);
  }
  for (const [assetPath, pattern] of [
    ['\\\\server\\share\\pet.png', /network or UNC path/],
    ['file:///C:/pet.png', /not a URL or device path/],
    ['relative-pet.png', /absolute local path/],
  ]) {
    result = await client.post('/api/settings', { action: 'enable', consent: true, asset: assetPath });
    assert.equal(result.status, 400);
    assert.match(result.data.error, pattern);
    assert.equal(existsSync(settingsPath), false);
  }

  result = await client.post('/api/settings', { action: 'update', opacity: 0.7 });
  assert.equal(result.status, 200);
  assert.equal(result.data.settings.enabled, false);
  assert.equal(result.data.settings.opacity, 0.7);

  result = await client.post('/api/settings', {
    action: 'enable', consent: true, asset, opacity: 0.8, scale: 1.5,
    captureIntervalMs: 500, monitor: 1, x: 10, y: 20,
  });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal(result.data.settings.enabled, true);
  assert.equal(result.data.settings.asset, resolve(asset));
  assert.equal(result.data.settings.schema, COMPANION_SETTINGS_SCHEMA);
  assert.equal(result.data.settings.captureIntervalMs, 500);
  assert.ok(existsSync(settingsPath));
  assert.equal(JSON.parse(readFileSync(settingsPath, 'utf8')).schema, COMPANION_SETTINGS_SCHEMA);

  result = await client.post('/api/settings', { action: 'run' }, wrongToken);
  assert.equal(result.status, 403);
  assert.equal(launches.length, 0);
  result = await client.post('/api/settings', { action: 'select-region' }, wrongToken);
  assert.equal(result.status, 403);
  assert.equal(regionSelections, 0);
  result = await client.post('/api/settings', { action: 'run' });
  assert.equal(result.status, 200);
  assert.equal(result.data.started, true);
  assert.equal(result.data.pid, 4242);
  assert.equal(launches.length, 1);
  assert.equal(launches[0].settings.enabled, true);
  assert.equal(launches[0].options.captureRoot, join(dir, 'v1', 'companion-captures'));

  result = await client.post('/api/settings', { action: 'select-region' });
  assert.equal(result.status, 200);
  assert.equal(regionSelections, 1);
  assert.deepEqual(result.data.settings.captureRect, { x: -20, y: 30, width: 640, height: 480 });
  assert.deepEqual(readdirSync(join(dir, 'v1')).filter(name => name.startsWith('region-')), []);

  result = await client.post('/api/settings', { action: 'clear-region' });
  assert.equal(result.status, 200);
  assert.equal(result.data.settings.captureRect, null);

  result = await client.post('/api/settings', { action: 'disable' });
  assert.equal(result.status, 200);
  assert.equal(result.data.settings.enabled, false);
  result = await client.post('/api/settings', { action: 'run' });
  assert.equal(result.status, 409);
  assert.match(result.data.error, /disabled/);
  assert.equal(launches.length, 1);
  const status = await client.get('/api/status');
  assert.equal(status.data.settings.enabled, false);
  assert.equal(status.data.settings.captureRect, null);
});

test('unified interface lists captures with derived status and requires confirmed deletion', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'deuterium-interface-captures-'));
  const root = join(dir, 'capture-custom-root');
  const client = await startTestInterface(t, { dir, captureRoot: root });
  const rendered = renderGameFrames(['e4'], {
    orientation: 'w', style: 'classic', theme: 'brown',
    squareSize: 56, marginX: 64, marginY: 64,
  });
  const older = 'capture-20261230T120000Z-a1b2c3d4';
  const newer = 'capture-20261230T130000Z-d4c3b2a1';
  const recording = 'capture-20261230T140000Z-ffffffff';
  writeRecognitionSession(root, older, [rendered.frames[0].png],
    { startedAtUtc: '2026-12-30T12:00:00.000Z' });
  writeRecognitionSession(root, newer, [rendered.frames[0].png],
    { startedAtUtc: '2026-12-30T13:00:00.000Z' });
  writeRecognitionSession(root, recording, [rendered.frames[0].png],
    { startedAtUtc: '2026-12-30T14:00:00.000Z', status: 'recording' });

  const { status, data } = await client.get('/api/status');
  assert.equal(status, 200);
  assert.deepEqual(data.captures.map(capture => capture.id), [recording, newer, older]);
  const complete = data.captures.find(capture => capture.id === newer);
  assert.equal(complete.status, 'complete');
  assert.equal(complete.derived.recognition.status, 'missing');
  assert.equal(complete.derived.reconstruction.status, 'missing');
  assert.deepEqual(complete.derived.reviews, []);
  const active = data.captures.find(capture => capture.id === recording);
  assert.equal(active.status, 'recording');
  assert.equal(active.derived.recognition.status, 'missing');

  let result = await client.post('/api/captures', { action: 'delete', id: newer, confirm: true },
    { 'X-Deuterium-Session': 'wrong-session-token-value' });
  assert.equal(result.status, 403);
  assert.equal(existsSync(join(root, newer)), true);
  result = await client.post('/api/captures', { action: 'delete', id: recording, confirm: true });
  assert.equal(result.status, 409);
  assert.match(result.data.error, /recording/);
  assert.equal(existsSync(join(root, recording)), true);
  result = await client.post('/api/captures', { action: 'delete', id: newer });
  assert.equal(result.status, 400);
  assert.match(result.data.error, /confirmation/);
  assert.equal(existsSync(join(root, newer)), true);
  result = await client.post('/api/captures', { action: 'delete', id: '../' + newer, confirm: true });
  assert.ok(result.status >= 400 && result.status < 500);
  result = await client.post('/api/captures', { action: 'delete', id: newer, confirm: true });
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, { id: newer, deleted: true });
  assert.equal(existsSync(join(root, newer)), false);
  assert.equal(existsSync(join(root, older)), true);
  const after = await client.get('/api/status');
  assert.deepEqual(after.data.captures.map(capture => capture.id), [recording, older]);
});

test('unified interface wires recognize, reconstruct and completion-gated review', { timeout: 60000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'deuterium-interface-review-'));
  const root = join(dir, 'captures');
  const connections = [];
  const trustedEngine = join(dir, 'trusted-engine.exe');
  let searches = 0;
  const engine = {
    name: 'Tritium 0.1.89', version: '0.1.89', multiPvLimit: 218,
    binarySha256: 'ab'.repeat(32), modelSha256: '4'.repeat(64),
    async search() { searches++; return []; },
    close() {},
  };
  const client = await startTestInterface(t, {
    dir, captureRoot: root, enginePath: trustedEngine,
    connectEngine: async path => { connections.push(path); return engine; },
    updateProfile: async (path, game) => {
      let data = { schema: 1, games: [] };
      if (existsSync(path)) data = JSON.parse(readFileSync(path, 'utf8'));
      if (data.games.some(entry => entry.id === game.id)) return false;
      data.games.push(game);
      mkdirSync(join(path, '..'), { recursive: true, mode: 0o700 });
      writeFileSync(path, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
      return true;
    },
  });
  const style = { orientation: 'w', style: 'classic', theme: 'brown',
    squareSize: 56, marginX: 64, marginY: 64 };
  const mate = renderGameFrames(['f3', 'e5', 'g4', 'Qh4#'], style);
  const mateId = 'capture-20261230T230000Z-90000001';
  writeRecognitionSession(root, mateId, mate.frames.map(frame => frame.png));
  const plain = renderGameFrames(['e4', 'e5'], style);
  const lockedId = 'capture-20261230T230000Z-90000002';
  writeRecognitionSession(root, lockedId, plain.frames.map(frame => frame.png));

  let result = await client.post('/api/captures', { action: 'recognize', id: mateId, orientation: 'auto' },
    { 'X-Deuterium-Session': 'wrong-session-token-value' });
  assert.equal(result.status, 403);
  assert.equal(existsSync(recognitionArtifactPath(join(root, mateId))), false);
  result = await client.post('/api/captures', { action: 'recognize', id: mateId, orientation: 'auto' });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal(result.data.summary.uncertainFrames, 0);
  result = await client.post('/api/captures', { action: 'recognize', id: lockedId });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  result = await client.post('/api/captures', { action: 'reconstruct', id: mateId });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal(result.data.status, 'verified-complete');
  assert.equal(result.data.reviewEligible, true);
  assert.deepEqual(result.data.completion.reason, 'checkmate');
  assert.equal(result.data.completion.result, '0-1');
  result = await client.post('/api/captures', { action: 'reconstruct', id: lockedId });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal(result.data.reviewEligible, false);

  let status = await client.get('/api/status');
  assert.equal(status.data.engineConfigured, true);
  let mateSummary = status.data.captures.find(capture => capture.id === mateId);
  assert.equal(mateSummary.derived.recognition.status, 'available');
  assert.equal(mateSummary.derived.reconstruction.status, 'available');
  assert.equal(mateSummary.derived.reconstruction.reviewEligible, true);
  const lockedSummary = status.data.captures.find(capture => capture.id === lockedId);
  assert.equal(lockedSummary.derived.reconstruction.reviewEligible, false);

  // Cached checkmate whose last recognized frame is now uncertain must be
  // refused at action time before any engine connection or review artifact.
  const recognitionPath = recognitionArtifactPath(join(root, mateId));
  const savedRecognition = readFileSync(recognitionPath, 'utf8');
  const alteredRecognition = JSON.parse(savedRecognition);
  const alteredLast = alteredRecognition.frames[alteredRecognition.frames.length - 1];
  alteredLast.status = 'uncertain';
  alteredLast.placement = null;
  alteredLast.uncertainSquares = [];
  writeFileSync(recognitionPath, JSON.stringify(alteredRecognition, null, 2) + '\n');
  result = await client.post('/api/captures', { action: 'review', id: mateId,
    side: 'w', depth: 5 });
  assert.equal(result.status, 409);
  assert.match(result.data.error, /current recognized frames|uncertain frame/);
  assert.equal(connections.length, 0);
  assert.deepEqual(reviewArtifacts(join(root, mateId)), []);
  const staleStatus = await client.get('/api/status');
  const staleMate = staleStatus.data.captures.find(capture => capture.id === mateId);
  assert.equal(staleMate.derived.reconstruction.status, 'invalid');
  writeFileSync(recognitionPath, savedRecognition);

  // Review engine path is trusted CLI launch config, never accepted from a request body.
  result = await client.post('/api/captures', { action: 'review', id: mateId,
    side: 'w', depth: 5 }, { 'X-Deuterium-Session': 'wrong-session-token-value' });
  assert.equal(result.status, 403);
  assert.equal(connections.length, 0);
  assert.deepEqual(reviewArtifacts(join(root, mateId)), []);
  result = await client.post('/api/captures', { action: 'review', id: mateId,
    enginePath: 'evil-engine.exe', side: 'w', depth: 5 });
  assert.equal(result.status, 400);
  assert.match(result.data.error, /Unsupported capture field: enginePath/);
  assert.equal(connections.length, 0);
  assert.deepEqual(reviewArtifacts(join(root, mateId)), []);

  // An interface launched without --engine refuses review before prepare/connect.
  const unconfiguredConnections = [];
  const unconfigured = await startTestInterface(t, {
    dir, captureRoot: root,
    connectEngine: async path => { unconfiguredConnections.push(path); return engine; },
  });
  const unconfiguredStatus = await unconfigured.get('/api/status');
  assert.equal(unconfiguredStatus.data.engineConfigured, false);
  result = await unconfigured.post('/api/captures', { action: 'review', id: mateId,
    side: 'w', depth: 5 });
  assert.equal(result.status, 409);
  assert.match(result.data.error, /not configured/i);
  assert.equal(unconfiguredConnections.length, 0);
  assert.deepEqual(reviewArtifacts(join(root, mateId)), []);

  // Unverified game is refused before any engine connection or artifact write.
  result = await client.post('/api/captures', { action: 'review', id: lockedId,
    side: 'w', depth: 5 });
  assert.equal(result.status, 409);
  assert.match(result.data.error, /Review is locked/);
  assert.equal(connections.length, 0);
  assert.deepEqual(reviewArtifacts(join(root, lockedId)), []);

  // Personalization validation happens before any engine connection.
  result = await client.post('/api/captures', { action: 'review', id: mateId,
    side: 'w', profile: 'learner1' });
  assert.equal(result.status, 400);
  assert.match(result.data.error, /Personalization requires both/);
  assert.equal(connections.length, 0);
  result = await client.post('/api/captures', { action: 'review', id: mateId,
    side: 'w', depth: 3 });
  assert.equal(result.status, 400);
  assert.equal(connections.length, 0);

  const profileFile = join(dir, 'v1', 'player-learner1.json');
  result = await client.post('/api/captures', { action: 'review', id: mateId,
    side: 'w', depth: 5, full: true,
    profile: 'learner1', consent: true });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal(connections.length, 1);
  assert.equal(connections[0], resolve(trustedEngine));
  assert.equal(searches, 2);
  const review = result.data.review;
  assert.equal(review.schema, CAPTURE_REVIEW_SCHEMA);
  assert.equal(review.analysis.side, 'w');
  assert.equal(review.analysis.depth, 5);
  assert.equal(review.analysis.full, true);
  assert.equal(review.analysis.personalization.mode, 'none');
  assert.equal(review.analysis.personalization.historyGames, 0);
  assert.equal(review.report.records.length, 2);
  assert.equal(review.profileStorage, 'saved');
  assert.deepEqual(review.engine, {
    name: engine.name, version: engine.version, multiPvLimit: engine.multiPvLimit,
    binarySha256: engine.binarySha256, modelSha256: engine.modelSha256,
  });
  assert.equal(review.htmlUrl, '/api/captures/' + mateId + '/review/' + review.reviewId + '/html');
  assert.equal(existsSync(join(root, mateId, 'derived',
    'review-' + CAPTURE_REVIEWER_VERSION + '-' + review.reviewId + '.json')), true);
  assert.equal(existsSync(profileFile), true);
  const profile = JSON.parse(readFileSync(profileFile, 'utf8'));
  assert.equal(profile.games.length, 1);
  assert.doesNotMatch(readFileSync(profileFile, 'utf8'), /Qh4#|"pgn"/);

  const htmlResponse = await fetch(client.origin + review.htmlUrl);
  assert.equal(htmlResponse.status, 200);
  assert.match(htmlResponse.headers.get('content-security-policy'), /default-src 'none'/);
  const html = await htmlResponse.text();
  assert.match(html, /Verified capture ending/);
  assert.match(html, /"captureGame"/);
  assert.doesNotMatch(html, /<script src=|https?:/);
  assert.equal((await fetch(client.origin + '/api/captures/' + mateId + '/frames/1')).status, 404);

  // Repeat with the same configuration reuses the cache and marks the profile duplicate.
  result = await client.post('/api/captures', { action: 'review', id: mateId,
    side: 'w', depth: 5, full: true,
    profile: 'learner1', consent: true });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal(result.data.review.reviewId, review.reviewId);
  assert.equal(result.data.review.profileStorage, 'duplicate');
  assert.equal(searches, 2);
  assert.equal(connections.length, 2);

  status = await client.get('/api/status');
  mateSummary = status.data.captures.find(capture => capture.id === mateId);
  assert.equal(mateSummary.derived.reviews.length, 1);
  assert.equal(mateSummary.derived.reviews[0].reviewId, review.reviewId);
  assert.equal(mateSummary.derived.reviews[0].htmlAvailable, true);
  assert.equal(mateSummary.derived.reviews[0].htmlUrl, review.htmlUrl);
  assert.equal(mateSummary.derived.reviews[0].historical, false);
  assert.equal(mateSummary.derived.reviews[0].current, true);

  // prepareCaptureReview is re-run at action time, not trusted from cached status.
  rmSync(reconstructionPaths(join(root, mateId)).pgn);
  result = await client.post('/api/captures', { action: 'review', id: mateId,
    side: 'w', depth: 5, full: true });
  assert.equal(result.status, 409);
  assert.match(result.data.error, /PGN file is missing/);
  assert.equal(searches, 2);
  assert.equal(connections.length, 2);
  assert.equal(reviewArtifacts(join(root, mateId)).length, 2);
  const historicalStatus = await client.get('/api/status');
  const historicalSummary = historicalStatus.data.captures.find(capture => capture.id === mateId);
  assert.equal(historicalSummary.derived.reconstruction.status, 'invalid');
  assert.equal(historicalSummary.derived.reviews.length, 1);
  assert.equal(historicalSummary.derived.reviews[0].historical, true);
  assert.equal(historicalSummary.derived.reviews[0].current, false);
  assert.equal(historicalSummary.derived.reviews[0].htmlAvailable, true);

  result = await client.post('/api/captures', { action: 'delete', id: mateId, confirm: true });
  assert.equal(result.status, 200);
  assert.equal(existsSync(join(root, mateId)), false);
});

test('interface lists saved reviews and compares them without new engine analysis', { timeout: 30000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'deuterium-interface-history-'));
  const root = join(dir, 'captures');
  const style = { orientation: 'w', style: 'classic', theme: 'brown',
    squareSize: 56, marginX: 64, marginY: 64 };
  const id = 'capture-20261230T234500Z-d0000010';
  await recognizedFixture(root, id, ['f3', 'e5', 'g4', 'Qh4#'], { render: style });
  await reconstructCaptureSession(id, { root });
  const engine = {
    name: 'Tritium 0.1.89', version: '0.1.89', multiPvLimit: 218,
    binarySha256: 'ab'.repeat(32), modelSha256: 'ef'.repeat(32),
    async search() { return []; },
  };
  const cacheRoot = join(dir, 'analysis-cache');
  const base = await reviewCaptureSession(engine, id, {
    root, side: 'w', depth: 5, full: false, cacheRoot,
  });
  const history = [
    { id: '1'.repeat(64), evidence: { defend: 1 } },
    { id: '2'.repeat(64), evidence: { defend: 1 } },
    { id: '3'.repeat(64), evidence: { defend: 1 } },
  ];
  const personalized = await reviewCaptureSession(engine, id, {
    root, side: 'w', depth: 5, full: false, cacheRoot,
    profile: { schema: 1, games: history },
  });
  const client = await startTestInterface(t, { dir, captureRoot: root });
  const list = await client.get('/api/captures/' + id + '/reviews');
  assert.equal(list.status, 200);
  assert.equal(list.data.schema, 'deuterium-review-history-v1');
  assert.equal(list.data.newEngineAnalysis, false);
  assert.equal(list.data.reviews.length, 2);
  const modes = list.data.reviews.map(review => review.personalization.mode).sort();
  assert.deepEqual(modes, ['none', 'profile-history']);
  for (const review of list.data.reviews) {
    assert.equal(review.cache, 'shared-local');
    assert.equal(review.decisionCount, 2);
    assert.deepEqual(review.counts, { uncertain: 1, 'allows-mate': 1 });
    assert.equal(review.lessons.length, 1);
    assert.equal(review.lessons[0].ply, 3);
  }
  const compare = await client.get('/api/captures/' + id + '/reviews/compare?left='
    + base.review.reviewId + '&right=' + personalized.review.reviewId);
  assert.equal(compare.status, 200);
  assert.equal(compare.data.schema, 'deuterium-review-diff-v1');
  assert.equal(compare.data.newEngineAnalysis, false);
  assert.deepEqual(compare.data.left.reviewId, base.review.reviewId);
  assert.deepEqual(compare.data.right.reviewId, personalized.review.reviewId);
  assert.ok(compare.data.changed.includes('personalization'));
  assert.equal(compare.data.changed.includes('engine'), false);
  assert.equal(compare.data.changed.includes('counts'), false);
  assert.equal(compare.data.details.personalization.left.mode, 'none');
  assert.equal(compare.data.details.personalization.right.mode, 'profile-history');
  assert.equal(compare.data.details.personalization.right.historyGames, 3);
  assert.equal(compare.data.lessons.added.length, 0);
  assert.equal(compare.data.lessons.removed.length, 0);
  assert.equal(compare.data.lessons.changed.length, 1);
  const changedLesson = compare.data.lessons.changed[0];
  assert.equal(changedLesson.ply, 3);
  assert.equal(changedLesson.played, 'g4');
  assert.equal(changedLesson.before.prior.games, 0);
  assert.equal(changedLesson.after.prior.games, 3);
  assert.equal(changedLesson.after.prior.hint, 'guided');
  const missing = await client.get('/api/captures/' + id + '/reviews/compare?left='
    + base.review.reviewId);
  assert.equal(missing.status, 400);
  const badId = await client.get('/api/captures/' + id + '/reviews/compare?left=bad&right='
    + personalized.review.reviewId);
  assert.equal(badId.status, 400);
  const unknown = await client.get('/api/captures/' + id + '/reviews/compare?left='
    + 'a'.repeat(16) + '&right=' + personalized.review.reviewId);
  assert.equal(unknown.status, 404);
  const script = await (await fetch(client.origin + '/interface.js')).text();
  assert.match(script, /Compare saved reviews/);
  assert.match(script, /\/reviews\/compare/);
});

test('interface serializes deletion with in-flight review and keeps the session intact', { timeout: 30000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'deuterium-interface-delete-race-'));
  const root = join(dir, 'captures');
  const style = { orientation: 'w', style: 'classic', theme: 'brown',
    squareSize: 56, marginX: 64, marginY: 64 };
  const id = 'capture-20261230T233000Z-b0000001';
  await recognizedFixture(root, id, ['f3', 'e5', 'g4', 'Qh4#'], { render: style });
  const reconstruction = await reconstructCaptureSession(id, { root });
  assert.equal(reconstruction.reviewEligible, true);
  let releaseSearch;
  const searchGate = new Promise(resolve => { releaseSearch = resolve; });
  let markSearchStarted;
  const searchStarted = new Promise(resolve => { markSearchStarted = resolve; });
  let searches = 0;
  const engine = {
    name: 'Tritium 0.1.89', version: '0.1.89', multiPvLimit: 218,
    binarySha256: 'ab'.repeat(32),
    async search() {
      searches++;
      if (searches === 1) {
        markSearchStarted();
        await searchGate;
      }
      return [];
    },
    close() {},
  };
  const client = await startTestInterface(t, {
    dir, captureRoot: root, enginePath: join(dir, 'trusted-engine.exe'),
    connectEngine: async () => engine,
  });
  const reviewPromise = client.post('/api/captures', { action: 'review', id, side: 'w', depth: 5 });
  await searchStarted;
  const busyDelete = await client.post('/api/captures', { action: 'delete', id, confirm: true });
  assert.equal(busyDelete.status, 409);
  assert.match(busyDelete.data.error, /in progress/i);
  assert.equal(existsSync(join(root, id, 'session.json')), true);
  releaseSearch();
  const reviewed = await reviewPromise;
  assert.equal(reviewed.status, 200, JSON.stringify(reviewed.data));
  assert.match(reviewed.data.review.reviewId, /^[a-f0-9]{16}$/);
  assert.equal(searches, 2);
  assert.equal(existsSync(join(root, id, 'session.json')), true);
  assert.equal(reviewArtifacts(join(root, id)).length, 2);
  const removed = await client.post('/api/captures', { action: 'delete', id, confirm: true });
  assert.equal(removed.status, 200);
  assert.deepEqual(removed.data, { id, deleted: true });
  assert.equal(existsSync(join(root, id)), false);
  const after = await client.get('/api/status');
  assert.equal(after.status, 200);
  assert.deepEqual(after.data.captures, []);
  assert.equal(after.data.capturesError, null);
});

test('second server is refused deletion while review is in flight and retry leaves no artifacts', { timeout: 30000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'deuterium-interface-cross-delete-'));
  const root = join(dir, 'captures');
  const style = { orientation: 'w', style: 'classic', theme: 'brown',
    squareSize: 56, marginX: 64, marginY: 64 };
  const id = 'capture-20261230T234000Z-c0000001';
  const otherId = 'capture-20261230T234000Z-c0000002';
  await recognizedFixture(root, id, ['f3', 'e5', 'g4', 'Qh4#'], { render: style });
  await reconstructCaptureSession(id, { root });
  writeRecognitionSession(root, otherId, [renderGameFrames(['e4'], style).frames[0].png]);
  let releaseSearch;
  const searchGate = new Promise(resolve => { releaseSearch = resolve; });
  let markSearchStarted;
  const searchStarted = new Promise(resolve => { markSearchStarted = resolve; });
  let searches = 0;
  const engine = {
    name: 'Tritium 0.1.89', version: '0.1.89', multiPvLimit: 218,
    binarySha256: 'ab'.repeat(32),
    async search() {
      searches++;
      if (searches === 1) {
        markSearchStarted();
        await searchGate;
      }
      return [];
    },
    close() {},
  };
  const first = await startTestInterface(t, {
    dir, captureRoot: root, enginePath: join(dir, 'engine-a.exe'),
    connectEngine: async () => engine,
  });
  const second = await startTestInterface(t, {
    dir, captureRoot: root, enginePath: join(dir, 'engine-b.exe'),
    connectEngine: async () => { throw new Error('second server must not connect'); },
  });
  const reviewPromise = first.post('/api/captures', { action: 'review', id, side: 'w', depth: 5 });
  await searchStarted;
  const lockPath = join(root, '.session-locks', id + '.lock');
  const heldMarker = readFileSync(lockPath, 'utf8');
  assert.equal(JSON.parse(heldMarker).pid, process.pid);
  const listed = await second.get('/api/status');
  assert.deepEqual(new Set(listed.data.captures.map(capture => capture.id)), new Set([id, otherId]));
  const busyDelete = await second.post('/api/captures', { action: 'delete', id, confirm: true });
  assert.equal(busyDelete.status, 409);
  assert.match(busyDelete.data.error, /busy|in progress/i);
  assert.equal(readFileSync(lockPath, 'utf8'), heldMarker);
  assert.equal(existsSync(join(root, id, 'session.json')), true);
  assert.equal(existsSync(join(root, otherId, 'session.json')), true);
  releaseSearch();
  const reviewed = await reviewPromise;
  assert.equal(reviewed.status, 200, JSON.stringify(reviewed.data));
  assert.equal(searches, 2);
  assert.equal(existsSync(lockPath), false);
  assert.equal(existsSync(join(root, id, 'session.json')), true);
  assert.equal(reviewArtifacts(join(root, id)).length, 2);
  const removed = await second.post('/api/captures', { action: 'delete', id, confirm: true });
  assert.equal(removed.status, 200, JSON.stringify(removed.data));
  assert.deepEqual(removed.data, { id, deleted: true });
  assert.equal(existsSync(join(root, id)), false);
  const after = await second.get('/api/status');
  assert.equal(after.status, 200);
  assert.deepEqual(after.data.captures.map(capture => capture.id), [otherId]);
  assert.equal(after.data.capturesError, null);
});

test('CLI deletion is refused during in-flight review and removes everything after', { timeout: 30000 }, async t => {
  const home = mkdtempSync(join(tmpdir(), 'deuterium-interface-cli-delete-'));
  const root = join(home, '.deuterium', 'v1', 'companion-captures');
  const style = { orientation: 'w', style: 'classic', theme: 'brown',
    squareSize: 56, marginX: 64, marginY: 64 };
  const id = 'capture-20261230T234500Z-c0000003';
  const otherId = 'capture-20261230T234500Z-c0000004';
  await recognizedFixture(root, id, ['f3', 'e5', 'g4', 'Qh4#'], { render: style });
  await reconstructCaptureSession(id, { root });
  writeRecognitionSession(root, otherId, [renderGameFrames(['e4'], style).frames[0].png]);
  let releaseSearch;
  const searchGate = new Promise(resolve => { releaseSearch = resolve; });
  let markSearchStarted;
  const searchStarted = new Promise(resolve => { markSearchStarted = resolve; });
  let searches = 0;
  const engine = {
    name: 'Tritium 0.1.89', version: '0.1.89', multiPvLimit: 218,
    binarySha256: 'ab'.repeat(32),
    async search() {
      searches++;
      if (searches === 1) {
        markSearchStarted();
        await searchGate;
      }
      return [];
    },
    close() {},
  };
  const client = await startTestInterface(t, {
    dir: home, captureRoot: root, enginePath: join(home, 'trusted-engine.exe'),
    connectEngine: async () => engine,
  });
  const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
  const env = { ...process.env, USERPROFILE: home, HOME: home };
  const runCli = (...args) => spawnSync(process.execPath, [cli, 'companion', ...args],
    { encoding: 'utf8', timeout: 20000, env });
  const reviewPromise = client.post('/api/captures', { action: 'review', id, side: 'w', depth: 5 });
  await searchStarted;
  const lockPath = join(root, '.session-locks', id + '.lock');
  const heldMarker = readFileSync(lockPath, 'utf8');
  const busyDelete = runCli('delete-capture', id, '--confirm');
  assert.notEqual(busyDelete.status, 0);
  assert.match(busyDelete.stderr, /busy/i);
  assert.equal(readFileSync(lockPath, 'utf8'), heldMarker);
  assert.equal(existsSync(join(root, id, 'session.json')), true);
  assert.equal(existsSync(join(root, otherId, 'session.json')), true);
  releaseSearch();
  const reviewed = await reviewPromise;
  assert.equal(reviewed.status, 200, JSON.stringify(reviewed.data));
  assert.equal(searches, 2);
  assert.equal(existsSync(lockPath), false);
  assert.equal(reviewArtifacts(join(root, id)).length, 2);
  const removed = runCli('delete-capture', id, '--confirm');
  assert.equal(removed.status, 0, removed.stderr);
  assert.deepEqual(JSON.parse(removed.stdout), { id, deleted: true });
  assert.equal(existsSync(join(root, id)), false);
  const after = await client.get('/api/status');
  assert.equal(after.status, 200);
  assert.deepEqual(after.data.captures.map(capture => capture.id), [otherId]);
  assert.equal(after.data.capturesError, null);
});

test('recognition and reconstruction writers honor the shared per-session lock', async () => {
  const root = mkdtempSync(join(tmpdir(), 'deuterium-writer-lock-'));
  try {
    const style = { orientation: 'w', style: 'classic', theme: 'brown',
      squareSize: 56, marginX: 64, marginY: 64 };
    const id = 'capture-20261230T235000Z-c0000005';
    const rendered = renderGameFrames(['e4', 'e5'], style);
    writeRecognitionSession(root, id, rendered.frames.map(frame => frame.png));
    await withCaptureSessionLock(id, async () => {
      await assert.rejects(() => recognizeCaptureSession(id, { root }), /Capture session is busy/);
      await assert.rejects(() => deleteCaptureSession(id, { root }), /Capture session is busy/);
    }, { root });
    assert.equal(existsSync(recognitionArtifactPath(join(root, id))), false);
    assert.equal(existsSync(join(root, id, 'session.json')), true);
    await recognizeCaptureSession(id, { root });
    await withCaptureSessionLock(id, async () => {
      await assert.rejects(() => reconstructCaptureSession(id, { root }), /Capture session is busy/);
      await assert.rejects(() => deleteCaptureSession(id, { root }), /Capture session is busy/);
    }, { root });
    assert.equal(existsSync(reconstructionPaths(join(root, id)).json), false);
    await reconstructCaptureSession(id, { root });
    const removed = await deleteCaptureSession(id, { root });
    assert.deepEqual(removed, { id, deleted: true });
    assert.equal(existsSync(join(root, id)), false);
    assert.equal(existsSync(join(root, '.session-locks', id + '.lock')), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('abandoned lock markers fail closed and concurrent deletion cannot overlap', async () => {
  const root = mkdtempSync(join(tmpdir(), 'deuterium-lock-abandoned-'));
  try {
    const style = { orientation: 'w', style: 'classic', theme: 'brown',
      squareSize: 56, marginX: 64, marginY: 64 };
    const id = 'capture-20270101T010000Z-d0000001';
    const otherId = 'capture-20270101T010000Z-d0000002';
    await recognizedFixture(root, id, ['e4', 'e5'], { render: style });
    writeRecognitionSession(root, otherId, [renderGameFrames(['e4'], style).frames[0].png]);
    const lockDirectory = join(root, '.session-locks');
    mkdirSync(lockDirectory, { recursive: true });
    const lockPath = join(lockDirectory, id + '.lock');
    const abandoned = JSON.stringify({
      pid: 999999, token: 'abandoned-marker', createdAtUtc: new Date().toISOString(),
    }) + '\n';
    writeFileSync(lockPath, abandoned, { mode: 0o600 });
    const attempts = await Promise.allSettled([
      deleteCaptureSession(id, { root }),
      deleteCaptureSession(id, { root }),
      deleteCaptureSession(id, { root }),
      recognizeCaptureSession(id, { root }),
      reconstructCaptureSession(id, { root }),
    ]);
    for (const attempt of attempts) {
      assert.equal(attempt.status, 'rejected');
      assert.match(attempt.reason.message, /Capture session is busy/);
    }
    assert.equal(readFileSync(lockPath, 'utf8'), abandoned);
    assert.equal(existsSync(join(root, id, 'session.json')), true);
    rmSync(lockPath);
    const concurrent = await Promise.allSettled([
      deleteCaptureSession(id, { root }),
      deleteCaptureSession(id, { root }),
      deleteCaptureSession(id, { root }),
      deleteCaptureSession(id, { root }),
      deleteCaptureSession(id, { root }),
    ]);
    const fulfilled = concurrent.filter(result => result.status === 'fulfilled');
    assert.equal(fulfilled.length, 1);
    assert.deepEqual(fulfilled[0].value, { id, deleted: true });
    assert.equal(existsSync(join(root, id)), false);
    assert.equal(existsSync(lockPath), false);
    assert.deepEqual((await listCaptureSessions({ root })).map(session => session.id), [otherId]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('lock release never removes a successor marker', async () => {
  const root = mkdtempSync(join(tmpdir(), 'deuterium-lock-successor-'));
  try {
    const id = 'capture-20270101T010500Z-d0000003';
    const lockDirectory = join(root, '.session-locks');
    const lockPath = join(lockDirectory, id + '.lock');
    const successorToken = 'successor-token-value';
    await withCaptureSessionLock(id, async () => {
      const holder = JSON.parse(readFileSync(lockPath, 'utf8'));
      assert.notEqual(holder.token, successorToken);
      const successor = JSON.stringify({
        pid: process.pid, token: successorToken, createdAtUtc: new Date().toISOString(),
      }) + '\n';
      writeFileSync(lockPath, successor);
      await assert.rejects(() => deleteCaptureSession(id, { root }), /Capture session is busy/);
      assert.equal(readFileSync(lockPath, 'utf8'), successor);
    }, { root });
    assert.equal(existsSync(lockPath), true);
    assert.equal(JSON.parse(readFileSync(lockPath, 'utf8')).token, successorToken);
    rmSync(lockPath);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('companion interface CLI prints a local URL and serves status', { timeout: 30000 }, async t => {
  const home = mkdtempSync(join(tmpdir(), 'deuterium-interface-cli-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
  const env = { ...process.env, USERPROFILE: home, HOME: home };
  const absent = spawnSync(process.execPath, [cli, 'companion', 'interface',
    '--engine', join(home, 'absent-engine.exe')], { encoding: 'utf8', timeout: 15000, env });
  assert.notEqual(absent.status, 0);
  assert.match(absent.stderr, /Review engine not found/);
  const child = spawn(process.execPath, [cli, 'companion', 'interface', '--port', '0'], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => { if (child.exitCode === null && !child.signalCode) child.kill(); });
  let output = '';
  const url = await new Promise((resolvePromise, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for interface URL: ' + output)), 15000);
    child.stdout.on('data', chunk => {
      output += chunk.toString('utf8');
      const match = /Deuterium interface: (http:\/\/127\.0\.0\.1:\d+\/)/.exec(output);
      if (match) { clearTimeout(timer); resolvePromise(match[1]); }
    });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('Interface exited early: ' + code + ' ' + output)); });
  });
  const response = await fetch(url + 'api/status');
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.schema, INTERFACE_STATUS_SCHEMA);
  assert.equal(data.settings.enabled, false);
  assert.equal(data.engineConfigured, false);
  assert.deepEqual(data.captures, []);
  const pageHtml = await (await fetch(url)).text();
  const tokenMatch = /<meta name="deuterium-session" content="([A-Za-z0-9_-]{16,})">/.exec(pageHtml);
  assert.ok(tokenMatch);
  assert.equal(output.includes(tokenMatch[1]), false);
  assert.equal(url.includes(tokenMatch[1]), false);
  assert.equal(JSON.stringify(data).includes(tokenMatch[1]), false);
  if (child.exitCode === null && !child.signalCode) {
    child.kill();
    await once(child, 'exit');
  }
  assert.equal(existsSync(join(home, '.deuterium', 'v1', 'companion.json')), false);
});
