#!/usr/bin/env node
// Derive a fresh validation opening book from a pinned CC0 Lichess
// chess-openings catalogue checkout. The retired clock_pilot book is excluded,
// and the optional judge is an older release binary (not either match arm).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Chess } from 'chess.js';
import { UciEngine } from './uci_match.mjs';
import { openingRoot } from './match_rules.mjs';

const sha256 = data => createHash('sha256').update(data).digest('hex');

function parseArgs(argv) {
  const a = {
    source: null, out: null, metadata: null, target: null, salt: null,
    exclude: [], judge: null, judgeDepth: 8, maxAbsCp: 45,
    maxPerEco: Infinity, maxPerFamily: Infinity,
  };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--help') { a.help = true; continue; }
    const value = argv[++i];
    if (!key.startsWith('--') || value === undefined || value.startsWith('--'))
      throw new Error('expected --option value: ' + key);
    if (key === '--source') a.source = value;
    else if (key === '--out') a.out = value;
    else if (key === '--metadata') a.metadata = value;
    else if (key === '--target') a.target = Number(value);
    else if (key === '--salt') a.salt = value;
    else if (key === '--exclude') a.exclude.push(value);
    else if (key === '--judge') a.judge = value;
    else if (key === '--judge-depth') a.judgeDepth = Number(value);
    else if (key === '--max-abs-cp') a.maxAbsCp = Number(value);
    else if (key === '--max-per-eco') a.maxPerEco = Number(value);
    else if (key === '--max-per-family') a.maxPerFamily = Number(value);
    else throw new Error('unknown option ' + key);
  }
  if (a.help) return a;
  if (!a.source || !a.out || !a.salt) throw new Error('--source, --out and --salt are required');
  if (!Number.isSafeInteger(a.target) || a.target < 1) throw new Error('--target must be a positive integer');
  if (!Number.isSafeInteger(a.judgeDepth) || a.judgeDepth < 1) throw new Error('invalid --judge-depth');
  if (!(a.maxAbsCp >= 0)) throw new Error('invalid --max-abs-cp');
  for (const key of ['maxPerEco', 'maxPerFamily'])
    if (!(a[key] === Infinity || (Number.isSafeInteger(a[key]) && a[key] >= 1)))
      throw new Error('invalid --' + key.replace(/[A-Z]/g, c => '-' + c.toLowerCase()));
  return a;
}

export function readCatalogue(sourceDir) {
  const files = readdirSync(sourceDir).filter(name => name.endsWith('.tsv')).sort();
  if (!files.length) throw new Error('no .tsv files in ' + sourceDir);
  const rows = [];
  const fileHashes = [];
  for (const file of files) {
    const text = readFileSync(join(sourceDir, file), 'utf8');
    fileHashes.push({ name: file, sha256: sha256(text), bytes: Buffer.byteLength(text) });
    const lines = text.trimEnd().split(/\r?\n/);
    if (!/^eco\tname\tpgn$/i.test(lines[0] || '')) throw new Error('unexpected header in ' + file);
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line) rows.push({ file, line });
    }
  }
  return { files, rows, fileHashes };
}

export function loadCandidates(sourceDir, salt, excludedRoots = new Set()) {
  const { files, rows, fileHashes } = readCatalogue(sourceDir);
  const candidates = [];
  let invalidPgn = 0, shortOrLong = 0;
  for (const { file, line } of rows) {
    const match = line.match(/^([^\t]+)\t([^\t]+)\t(.+)$/);
    if (!match) continue;
    const [, eco, name, pgn] = match;
    let board;
    try {
      board = new Chess();
      board.loadPgn(pgn);
    } catch {
      invalidPgn++;
      continue;
    }
    const moves = board.history({ verbose: true }).map(move => move.lan);
    if (moves.length < 6 || moves.length > 14 || board.isGameOver()) {
      shortOrLong++;
      continue;
    }
    const opening = 'startpos moves ' + moves.join(' ');
    let root;
    try { root = openingRoot(opening); } catch { continue; }
    if (excludedRoots.has(root)) continue;
    candidates.push({
      rank: sha256(salt + ':' + line), eco, family: name.split(':')[0], name,
      opening, root, sourceFile: file,
    });
  }
  candidates.sort((a, b) => a.rank.localeCompare(b.rank) || a.opening.localeCompare(b.opening));
  const seen = new Set();
  const unique = [];
  for (const candidate of candidates) {
    if (seen.has(candidate.root)) continue;
    seen.add(candidate.root);
    unique.push(candidate);
  }
  return { files, rows, fileHashes, candidates: unique, invalidPgn, shortOrLong };
}

async function judgeOpening(engine, opening, depth) {
  await engine.newGame();
  engine.send('position ' + opening);
  engine.send('go depth ' + depth);
  let cp = null;
  let sawMate = false;
  await engine.waitFor(line => {
    if (line.startsWith('info depth ' + depth + ' ')) {
      const score = line.match(/\bscore (cp|mate) (-?\d+)/);
      if (score) {
        if (score[1] === 'cp') { cp = Number(score[2]); sawMate = false; }
        else { cp = null; sawMate = true; }
      }
    }
    return line.startsWith('bestmove ');
  }, 120000);
  return { cp, sawMate };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log([
      'Derive a fresh Xenon validation opening book from pinned Lichess TSVs.',
      '  node tools/xenon_validation_openings.mjs --source <tsv-dir> --out openings.json',
      '    --target <n> --salt <string> [--metadata metadata.json] [--exclude openings.json]...',
      '    [--judge Tritium-0.1.89.exe] [--judge-depth 8] [--max-abs-cp 45]',
      '    [--max-per-eco n] [--max-per-family n]',
      '',
      'Rows are ranked by SHA-256(salt + ":" + TSV row), filtered to 6-14 ply',
      'non-terminal positions with unique roots, and optionally excluded by root.',
      'The optional judge keeps positions with |depth-N UCI cp| <= max-abs-cp.',
    ].join('\n'));
    return;
  }
  const excludedRoots = new Set();
  const exclusionFiles = [];
  for (const file of args.exclude) {
    const text = readFileSync(file, 'utf8');
    exclusionFiles.push({ path: resolve(file), sha256: sha256(text) });
    for (const entry of JSON.parse(text)) {
      const opening = typeof entry === 'string' ? entry : entry.opening;
      if (typeof opening === 'string') excludedRoots.add(openingRoot(opening));
    }
  }
  const source = resolve(args.source);
  const loaded = loadCandidates(source, args.salt, excludedRoots);
  console.error(`catalogue rows=${loaded.rows.length} eligibleUnique=${loaded.candidates.length} invalidPgn=${loaded.invalidPgn} filteredLengthOrTerminal=${loaded.shortOrLong} excludedRoots=${excludedRoots.size}`);
  const ecoCounts = new Map(), familyCounts = new Map();
  const selected = [];
  let skippedCaps = 0, evaluated = 0, rejectedByEval = 0, rejectedMate = 0;
  let judge = null;
  let judgeInfo = null;
  try {
    if (args.judge) {
      const judgePath = resolve(args.judge);
      const judgeBytes = readFileSync(judgePath);
      judgeInfo = { path: judgePath, sha256: sha256(judgeBytes), bytes: judgeBytes.length, depth: args.judgeDepth, maxAbsCp: args.maxAbsCp };
      judge = new UciEngine(judgePath, { options: { Threads: 1, Hash: 16, MultiPV: 1 } });
      await judge.init();
    }
    for (const candidate of loaded.candidates) {
      if (selected.length >= args.target) break;
      if ((ecoCounts.get(candidate.eco) ?? 0) >= args.maxPerEco
          || (familyCounts.get(candidate.family) ?? 0) >= args.maxPerFamily) {
        skippedCaps++;
        continue;
      }
      let judgeCp = null;
      if (judge) {
        evaluated++;
        const result = await judgeOpening(judge, candidate.opening, args.judgeDepth);
        if (result.sawMate || result.cp === null) { rejectedMate++; continue; }
        if (Math.abs(result.cp) > args.maxAbsCp) { rejectedByEval++; continue; }
        judgeCp = result.cp;
      }
      selected.push({
        eco: candidate.eco, family: candidate.family, opening: candidate.opening,
        ...(judge ? { judge_cp: judgeCp } : {}), rank: candidate.rank, source_file: candidate.sourceFile,
      });
      ecoCounts.set(candidate.eco, (ecoCounts.get(candidate.eco) ?? 0) + 1);
      familyCounts.set(candidate.family, (familyCounts.get(candidate.family) ?? 0) + 1);
    }
  } finally {
    if (judge) {
      const closed = new Promise(resolve => judge.child.once('close', resolve));
      judge.quit();
      await Promise.race([closed, new Promise(resolve => setTimeout(resolve, 2000))]);
    }
  }
  if (selected.length < args.target)
    throw new Error(`only ${selected.length} positions selected for target ${args.target} (evaluated ${evaluated}, rejectedByEval ${rejectedByEval}, rejectedMate ${rejectedMate}, skippedCaps ${skippedCaps})`);
  writeFileSync(resolve(args.out), JSON.stringify(selected, null, 2) + '\n');
  const metadata = {
    schema: 'tritium-xenon-opening-book-v1',
    generatedAt: new Date().toISOString(),
    salt: args.salt, target: args.target, selected: selected.length,
    selectionRule: 'sort eligible unique roots by sha256(salt + ":" + raw TSV row); optional judge |cp| <= maxAbsCp; optional per-ECO/family caps',
    source: { files: loaded.fileHashes, totalRows: loaded.rows.length, eligibleUniqueRoots: loaded.candidates.length,
      invalidPgn: loaded.invalidPgn, filteredLengthOrTerminal: loaded.shortOrLong },
    exclusions: { files: exclusionFiles, excludedRoots: excludedRoots.size },
    caps: { maxPerEco: args.maxPerEco === Infinity ? null : args.maxPerEco,
      maxPerFamily: args.maxPerFamily === Infinity ? null : args.maxPerFamily, skippedCaps },
    judge: judgeInfo ? { ...judgeInfo, evaluated, rejectedByEval, rejectedMate } : null,
    output: { path: resolve(args.out), sha256: sha256(readFileSync(resolve(args.out))) },
  };
  if (args.metadata) writeFileSync(resolve(args.metadata), JSON.stringify(metadata, null, 2) + '\n');
  console.error(`selected=${selected.length} judgeEvaluated=${evaluated} rejectedByEval=${rejectedByEval} rejectedMate=${rejectedMate} skippedCaps=${skippedCaps}`);
  console.log(JSON.stringify({ output: resolve(args.out), selected: selected.length, metadata: args.metadata ? resolve(args.metadata) : null }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error('xenon_validation_openings: ' + (error?.message ?? error)); process.exitCode = 1; });
}
