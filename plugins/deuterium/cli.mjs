#!/usr/bin/env node
import { plan, progress, record, today } from './curriculum.mjs';
import { mkdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { practice } from './practice.mjs';
import { connect } from './engine.mjs';
import { analyze, replay } from './coach.mjs';
import { defaultAnalysisCacheRoot } from './analysis-cache.mjs';
import { estimate, topics, profilePath, readProfile, update } from './model.mjs';
import { companionSettingsPath, companionOverlayPath, readCompanionSettings,
  writeCompanionSettings, validateCompanionSettings, launchCompanion,
  companionCaptureRoot, listCaptureSessions, deleteCaptureSession, readCaptureRegionFile,
  runCompanionRegionSelector } from './companion.mjs';
import { recognizeCaptureSession } from './recognition.mjs';
import { reconstructCaptureSession } from './reconstruction.mjs';
import { prepareCaptureReview, reviewCaptureSession } from './capture-review.mjs';

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: { html: { type: 'string' }, engine: { type: 'string' }, side: { type: 'string' }, depth: { type: 'string' },
    profile: { type: 'string' }, consent: { type: 'boolean' }, full: { type: 'boolean' },
    confirm: { type: 'boolean' }, help: { type: 'boolean' },
    asset: { type: 'string' }, monitor: { type: 'string' }, x: { type: 'string' }, y: { type: 'string' },
    opacity: { type: 'string' }, scale: { type: 'string' }, 'capture-interval-ms': { type: 'string' },
    orientation: { type: 'string' }, pgn: { type: 'string' }, port: { type: 'string' } }
});
const [command, file] = positionals;
const usage = [
  'deuterium check --engine PATH',
  'deuterium review GAME.pgn --engine PATH --side w|b [--depth 6] [--full] [--html NEW.html] [--profile ALIAS --consent]',
  'deuterium drill --html NEW.html [--full | --profile ALIAS --consent]',
  'deuterium record RESULT.json --profile ALIAS --consent',
  'deuterium progress --profile ALIAS',
  'deuterium inspect --profile ALIAS',
  'deuterium export --profile ALIAS',
  'deuterium delete --profile ALIAS --confirm',
  'deuterium companion enable [--asset PATH] [--monitor N] [--x N --y N] [--opacity 0.2..1.0] [--scale 0.1..4.0] [--capture-interval-ms 250..10000]',
  'deuterium companion disable',
  'deuterium companion status',
  'deuterium companion run',
  'deuterium companion select-region',
  'deuterium companion clear-region',
  'deuterium companion captures',
  'deuterium companion delete-capture ID --confirm',
  'deuterium companion recognize SESSION_ID [--orientation auto|w|b]',
  'deuterium companion reconstruct SESSION_ID [--pgn NEW.pgn]',
  'deuterium companion review SESSION_ID --engine PATH --side w|b [--depth 6] [--full] [--html NEW.html] [--profile ALIAS --consent]',
  'deuterium companion interface [--engine PATH] [--port N]'
].join('\n');

function integerOption(value, name, minimum = null) {
  const parsed = Number(value);
  if (String(value).trim() === '' || !Number.isSafeInteger(parsed)
      || (minimum !== null && parsed < minimum))
    throw new Error('Invalid ' + name);
  return parsed;
}

function numberOption(value, name, minimum, maximum) {
  const parsed = Number(value);
  if (String(value).trim() === '' || !Number.isFinite(parsed) || parsed < minimum || parsed > maximum)
    throw new Error(name + ' must be between ' + minimum + ' and ' + maximum);
  return parsed;
}

async function companionCommand(tokens, args) {
  const [action = 'status', value, ...extra] = tokens;
  const settingsPath = companionSettingsPath();
  if (!['enable','disable','status','run','select-region','clear-region','captures',
        'delete-capture','recognize','reconstruct','review','interface'].includes(action) || extra.length > 0)
    throw new Error(usage);
  if (!['delete-capture','recognize','reconstruct','review'].includes(action) && value !== undefined)
    throw new Error(usage);
  if (action === 'interface') {
    const port = args.port === undefined ? 0 : integerOption(args.port, '--port', 0);
    if (port > 65535) throw new Error('--port must be an integer from 0 to 65535');
    let enginePath = null;
    if (args.engine !== undefined) {
      if (!args.engine.trim()) throw new Error('Invalid --engine path');
      enginePath = resolve(args.engine);
      let info;
      try { info = await stat(enginePath); }
      catch { throw new Error('Review engine not found: ' + enginePath); }
      if (!info.isFile()) throw new Error('Review engine is not a file: ' + enginePath);
    }
    const { startInterfaceServer } = await import('./interface.mjs');
    const running = await startInterfaceServer({ port, enginePath });
    console.log('Deuterium interface: ' + running.url);
    console.log('Local only. Press Ctrl+C to stop.');
    let stopping = false;
    const stop = () => {
      if (stopping) return;
      stopping = true;
      running.close().then(() => process.exit(0), () => process.exit(1));
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    return new Promise(() => {});
  }
  if (action === 'captures') return console.log(JSON.stringify(await listCaptureSessions(), null, 2));
  if (action === 'delete-capture') {
    if (value === undefined) throw new Error('Specify a capture session id');
    if (!args.confirm) throw new Error('Capture deletion requires --confirm');
    return console.log(JSON.stringify(await deleteCaptureSession(value), null, 2));
  }
  if (action === 'recognize') {
    if (value === undefined) throw new Error('Specify a capture session id');
    const orientation = args.orientation ?? 'auto';
    if (!['auto','w','b'].includes(orientation))
      throw new Error('--orientation must be auto, w or b');
    return console.log(JSON.stringify(await recognizeCaptureSession(value, { orientation }), null, 2));
  }
  if (action === 'reconstruct') {
    if (value === undefined) throw new Error('Specify a capture session id');
    const result = await reconstructCaptureSession(value);
    if (args.pgn !== undefined) {
      if (!args.pgn.trim()) throw new Error('Invalid --pgn path');
      const target = resolve(args.pgn);
      await writeFile(target, result.pgn, { flag: 'wx', mode: 0o600 });
      result.pgnCopy = target;
    }
    return console.log(JSON.stringify(result, null, 2));
  }
  if (action === 'review') {
    if (value === undefined) throw new Error('Specify a capture session id');
    if (!args.engine) throw new Error('Review requires --engine PATH');
    if (!['w','b'].includes(args.side)) throw new Error('Review requires --side w or b');
    if (args.depth !== undefined) {
      const depth = Number(args.depth);
      if (!Number.isInteger(depth) || depth < 4 || depth > 10)
        throw new Error('--depth must be an integer from 4 to 10');
    }
    const profile = args.profile === undefined ? null : profilePath(args.profile);
    if ((profile === null) !== !args.consent)
      throw new Error('Personalization requires both --profile and --consent');
    if (args.html !== undefined && !args.html.trim()) throw new Error('Invalid --html path');
    await prepareCaptureReview(value);
    const engine = await connect(args.engine);
    try {
      const reviewed = await reviewCaptureSession(engine, value, {
        side: args.side, depth: Number(args.depth ?? 6),
        profile: profile ? await readProfile(profile) : { games: [] },
        full: !!args.full, cacheRoot: defaultAnalysisCacheRoot(),
      });
      if (profile)
        reviewed.review.profileStorage = await update(profile, reviewed.game) ? 'saved' : 'duplicate';
      if (args.html !== undefined) {
        const target = resolve(args.html);
        await writeFile(target, reviewed.html, { flag: 'wx', mode: 0o600 });
        reviewed.review.htmlCopy = target;
      }
      return console.log(JSON.stringify(reviewed.review, null, 2));
    } finally {
      engine.close();
    }
  }
  const settings = await readCompanionSettings(settingsPath);
  if (action === 'enable') {
    settings.enabled = true;
    if (args.asset !== undefined) {
      if (!args.asset.trim()) throw new Error('Invalid --asset');
      const asset = resolve(args.asset);
      if (!(await stat(asset)).isFile()) throw new Error('Companion asset is not a file: ' + asset);
      settings.asset = asset;
    }
    if (args.monitor !== undefined) settings.monitor = integerOption(args.monitor, '--monitor', 1);
    if (args.x !== undefined) settings.x = integerOption(args.x, '--x');
    if (args.y !== undefined) settings.y = integerOption(args.y, '--y');
    if (args.opacity !== undefined) settings.opacity = numberOption(args.opacity, '--opacity', 0.2, 1);
    if (args.scale !== undefined) settings.scale = numberOption(args.scale, '--scale', 0.1, 4);
    if (args['capture-interval-ms'] !== undefined)
      settings.captureIntervalMs = integerOption(args['capture-interval-ms'], '--capture-interval-ms');
    validateCompanionSettings(settings);
    await writeCompanionSettings(settings, settingsPath);
    return console.log(JSON.stringify({ ...settings, settingsPath }, null, 2));
  }
  if (action === 'disable') {
    settings.enabled = false;
    await writeCompanionSettings(settings, settingsPath);
    return console.log(JSON.stringify({ ...settings, settingsPath }, null, 2));
  }
  if (action === 'status') {
    const overlayPath = companionOverlayPath();
    return console.log(JSON.stringify({
      ...settings, settingsPath, overlayPath, overlayBuilt: existsSync(overlayPath),
      captureRoot: companionCaptureRoot()
    }, null, 2));
  }
  if (action === 'select-region') {
    const directory = dirname(settingsPath);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const temporary = join(directory, 'region-' + randomUUID() + '.json');
    try {
      await runCompanionRegionSelector(temporary);
      settings.captureRect = await readCaptureRegionFile(temporary);
      validateCompanionSettings(settings);
      await writeCompanionSettings(settings, settingsPath);
      return console.log(JSON.stringify({ ...settings, settingsPath }, null, 2));
    } finally {
      await unlink(temporary).catch(() => {});
    }
  }
  if (action === 'clear-region') {
    settings.captureRect = null;
    await writeCompanionSettings(settings, settingsPath);
    return console.log(JSON.stringify({ ...settings, settingsPath }, null, 2));
  }
  const launched = await launchCompanion(settings);
  return console.log(JSON.stringify({ started: true, pid: launched.pid, overlayPath: launched.overlayPath,
    captureRoot: companionCaptureRoot() }));
}

async function main() {
  if (args.help || !command) return console.log(usage);
  if (command === 'companion') return companionCommand(positionals.slice(1), args);
  const path = args.profile === undefined ? null : profilePath(args.profile);
  if (['review','drill','record'].includes(command) && (!!path !== !!args.consent))
    throw new Error('Personalization requires both --profile and --consent');
  if (command === 'drill') {
    if (!args.html) throw new Error(usage);
    const profile = path ? await readProfile(path) : { schema:1, games:[] };
    if (args.full && path) throw new Error('Full bank practice runs without a profile');
    const session = plan(profile, today(), args.profile, args.full);
    if (session.lessons.length) {
      await writeFile(args.html, practice({ ...session, downloadable: !!path }), {flag:'wx',mode:0o600});
      console.log('Practice positions', session.lessons.length);
    } else console.log('Next review', new Date(session.next * 86400000).toISOString().slice(0,10), 'UTC');
    return;
  }
  if (command === 'record') {
    if (!path || !file) throw new Error(usage);
    const result = JSON.parse(await readFile(file,'utf8'));
    await update(path, data => record(data, result, today(), args.profile));
    return console.log('Saved practice results', result.attempts.length);
  }
  if (['inspect','export','delete','progress'].includes(command)) {
    if (!path) throw new Error('Specify a local profile alias');
    if (command === 'delete') {
      if (!args.confirm) throw new Error('Deletion requires --confirm');
      await update(path, null);
      return console.log('Profile deleted');
    }
    const data = await readProfile(path);
    if (command === 'progress') return console.log(JSON.stringify(progress(data.drills),null,2));
    const stats = topics.map(topic => ({ topic, ...estimate(data.games, topic) }));
    return console.log(JSON.stringify(command === 'export' ? data : stats, null, 2));
  }
  if (!['check','review'].includes(command) || !args.engine) throw new Error(usage);
  let moves;
  if (command === 'review') {
    if (!file || positionals.length !== 2) throw new Error(usage);
    try { moves = replay(await readFile(file, 'utf8')); }
    catch { throw new Error('Could not replay a completed standard game. Check the PGN, moves and result.'); }
  }
  const engine = await connect(args.engine);
  try {
    if (command === 'check') return console.log(engine.name + ' ready');
    const profile = path ? await readProfile(path) : { games: [] };
    const { report, game } = await analyze(engine, moves, args.side, Number(args.depth ?? 6), profile, args.full,
      { cacheRoot: defaultAnalysisCacheRoot() });
    report.storage = path ? (await update(path, game) ? 'saved' : 'duplicate') : 'off';
    if (args.html) await writeFile(args.html, practice(report), { flag:'wx', mode:0o600 });
    console.log(JSON.stringify(report, null, 2));
  } finally { engine.close(); }
}
main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
