import { positions } from './positions.mjs';
import { plan, progress, record, solves, state } from './curriculum.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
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
import { searchWithAnalysisCache, readCachedAnalysis, analysisCachePath } from './analysis-cache.mjs';
import { defaultCompanionSettings, validateCompanionSettings, readCompanionSettings,
  writeCompanionSettings, companionLaunchArgs, companionOverlayPath, launchCompanion } from './companion.mjs';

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
    const engine = { name: 'Tritium 0.1.89', version: '0.1.89', multiPvLimit: 218, search };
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

test('companion settings are opt-in, private and round-trip through an atomic file', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'deuterium-companion-'));
  try {
    const path = join(dir, 'v1', 'companion.json');
    const defaults = defaultCompanionSettings();
    assert.deepEqual(await readCompanionSettings(path), defaults);
    const settings = { ...defaults, enabled: true, asset: join(dir, 'pet.png'), monitor: 2,
      x: -40, y: 120, opacity: 0.85, scale: 1.5 };
    assert.equal(validateCompanionSettings(settings), settings);
    await writeCompanionSettings(settings, path);
    assert.deepEqual(await readCompanionSettings(path), settings);
    assert.match(readFileSync(path, 'utf8'), /deuterium-companion-settings-v1/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('companion validation rejects malformed settings and launch arguments', async () => {
  const defaults = defaultCompanionSettings();
  for (const bad of [
    { ...defaults, schema: 'old' }, { ...defaults, enabled: 'yes' },
    { ...defaults, asset: '' }, { ...defaults, monitor: 0 }, { ...defaults, monitor: 1.5 },
    { ...defaults, x: 1.5 }, { ...defaults, opacity: 1.1 }, { ...defaults, scale: 0.05 },
    { ...defaults, extra: true }, (({ x, ...rest }) => rest)(defaults),
  ]) assert.throws(() => validateCompanionSettings(bad));
  const settings = { ...defaults, enabled: true, asset: 'pet.png', monitor: 2, x: -40, y: 120,
    opacity: 0.85, scale: 1.5 };
  assert.deepEqual(companionLaunchArgs(settings), ['--asset', 'pet.png', '--monitor', '2',
    '--x', '-40', '--y', '120', '--opacity', '0.85', '--scale', '1.5']);
  assert.deepEqual(companionLaunchArgs(defaults), ['--opacity', '1']);
  await assert.rejects(() => launchCompanion(defaults), /disabled/);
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
    assert.equal(initial.schema, 'deuterium-companion-settings-v1');
    const refused = run('run');
    assert.notEqual(refused.status, 0);
    assert.match(refused.stderr, /disabled/);
    const enabled = run('enable', '--x', '12', '--y', '34', '--monitor', '1',
      '--opacity', '0.85', '--scale', '1.5');
    assert.equal(enabled.status, 0, enabled.stderr);
    const saved = JSON.parse(enabled.stdout);
    assert.equal(saved.enabled, true);
    assert.equal(saved.x, 12);
    assert.equal(saved.y, 34);
    assert.equal(saved.monitor, 1);
    assert.equal(saved.opacity, 0.85);
    assert.equal(saved.scale, 1.5);
    const disabled = run('disable');
    assert.equal(disabled.status, 0, disabled.stderr);
    assert.equal(JSON.parse(disabled.stdout).enabled, false);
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
