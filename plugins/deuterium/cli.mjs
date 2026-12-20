#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { practice } from './practice.mjs';
import { connect } from './engine.mjs';
import { analyze, replay } from './coach.mjs';
import { estimate, topics, profilePath, readProfile, update } from './model.mjs';

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: { html: { type: 'string' }, engine: { type: 'string' }, side: { type: 'string' }, depth: { type: 'string' },
    profile: { type: 'string' }, consent: { type: 'boolean' }, full: { type: 'boolean' },
    confirm: { type: 'boolean' }, help: { type: 'boolean' } }
});
const [command, file] = positionals;
const usage = [
  'deuterium check --engine PATH',
  'deuterium review GAME.pgn --engine PATH --side w|b [--depth 6] [--full] [--html NEW.html] [--profile ALIAS --consent]',
  'deuterium inspect --profile ALIAS',
  'deuterium export --profile ALIAS',
  'deuterium delete --profile ALIAS --confirm'
].join('\n');

async function main() {
  if (args.help || !command) return console.log(usage);
  const path = args.profile === undefined ? null : profilePath(args.profile);
  if (['inspect','export','delete'].includes(command)) {
    if (!path) throw new Error('Specify a local profile alias');
    if (command === 'delete') {
      if (!args.confirm) throw new Error('Deletion requires --confirm');
      await update(path, null);
      return console.log('Profile deleted');
    }
    const data = await readProfile(path);
    const stats = topics.map(topic => ({ topic, ...estimate(data.games, topic) }));
    return console.log(JSON.stringify(command === 'export' ? data : stats, null, 2));
  }
  if (!['check','review'].includes(command) || !args.engine) throw new Error(usage);
  if (command === 'review' && (!!path !== !!args.consent))
    throw new Error('Personalization requires both --profile and --consent');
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
    const { report, game } = await analyze(engine, moves, args.side, Number(args.depth ?? 6), profile, args.full);
    report.storage = path ? (await update(path, game) ? 'saved' : 'duplicate') : 'off';
    if (args.html) await writeFile(args.html, practice(report), { flag:'wx', mode:0o600 });
    console.log(JSON.stringify(report, null, 2));
  } finally { engine.close(); }
}
main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
