#!/usr/bin/env node
// Validate fixed-sample search_sprt shards, pool their pairs, and compute both
// the standard paired bootstrap and an opening-cluster bootstrap.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadOpenings, summarizeSearchSprt, validateSchedule } from './search_sprt.mjs';
import { candidatePoints } from './promotion_gate.mjs';
import { openingRoot } from './match_rules.mjs';
import { rng } from './paired_clock.mjs';

const SPRT_SCHEMA = 'tritium-search-sprt-v1';
const DRAWS = new Set(['stalemate', 'material', 'repetition', 'fifty-move', 'ply-limit']);
const DECISIVE = new Set(['checkmate', 'time-loss']);
const sha256 = data => createHash('sha256').update(data).digest('hex');

function canonical(value) {
  if (value === undefined) return 'undefined';
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object')
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  return JSON.stringify(value);
}

export function clusterBootstrap(clusters, { resamples = 10000, seed = 1927 } = {}) {
  if (!Array.isArray(clusters) || clusters.length < 2 || clusters.some(c => !Array.isArray(c) || !c.length))
    throw new Error('clusterBootstrap expects at least two non-empty score arrays');
  if (!Number.isSafeInteger(resamples) || resamples < 100) throw new Error('invalid resamples');
  const sums = clusters.map(c => c.reduce((a, b) => a + b, 0));
  const counts = clusters.map(c => c.length);
  const random = rng(seed);
  const elos = [];
  for (let k = 0; k < resamples; k++) {
    let points = 0, pairs = 0;
    for (let i = 0; i < clusters.length; i++) {
      const j = Math.floor(random() * clusters.length);
      points += sums[j];
      pairs += counts[j];
    }
    const score = points / (2 * pairs);
    elos.push(score <= 0 ? -Infinity : score >= 1 ? Infinity : 400 * Math.log10(score / (1 - score)));
  }
  elos.sort((a, b) => a - b);
  const lowIndex = Math.floor((resamples - 1) * 0.025);
  const highIndex = Math.floor((resamples - 1) * 0.975);
  const sizes = clusters.map(c => c.length);
  return {
    resamples, seed, clusters: clusters.length,
    pairsPerCluster: { min: Math.min(...sizes), max: Math.max(...sizes),
      mean: sizes.reduce((a, b) => a + b, 0) / sizes.length },
    elo95: [elos[lowIndex], elos[highIndex]], degenerate: elos[lowIndex] === elos[highIndex],
  };
}

function gameTimeLoss(game, pairIndex) {
  if (!['1-0', '0-1', '1/2-1/2'].includes(game.result))
    throw new Error('invalid result at pair ' + pairIndex);
  if (typeof game.aIsWhite !== 'boolean') throw new Error('missing aIsWhite at pair ' + pairIndex);
  const allowed = game.result === '1/2-1/2' ? DRAWS : DECISIVE;
  if (!allowed.has(game.reason)) throw new Error('invalid game reason at pair ' + pairIndex);
  return game.reason === 'time-loss' ? 1 : 0;
}

export function analyzeShards(shards, {
  openings = null, expectedPairs = null, expectedShards = null, expectedOpenings = null,
  minLower95 = null, clusterMinLower95 = null,
  requireZeroTimeLoss = false, requireFixedSample = false,
  requireEqualClusters = false, requireSameBinary = false,
  resamples = 10000, clusterSeed = 1927,
} = {}) {
  if (!Array.isArray(shards) || !shards.length) throw new Error('no shard records');
  if (expectedShards !== null && shards.length !== expectedShards)
    throw new Error(`expected ${expectedShards} shards, got ${shards.length}`);
  const records = shards.map((entry, index) => {
    const record = entry.record ?? entry;
    if (!record || record.schema !== SPRT_SCHEMA || !Array.isArray(record.pairs) || !record.config)
      throw new Error('invalid shard record at ' + index);
    return { entry, record };
  });
  const seedList = records.map(({ record }) => record.config.seed);
  if (!seedList.every(Number.isSafeInteger)) throw new Error('shard seed missing');
  const seedsUnique = new Set(seedList).size === seedList.length;
  const pins = records.map(({ record }) => ({
    baselineSha: record.config.baseline?.sha256 ?? null,
    candidateSha: record.config.candidate?.sha256 ?? null,
    evalASha: record.config.evalA?.sha256 ?? null,
    evalBSha: record.config.evalB?.sha256 ?? null,
    optionsA: record.config.optionsA, optionsB: record.config.optionsB,
    movetime: record.config.movetime, clock: record.config.clock ?? null,
    maxPlies: record.config.maxPlies, minPairs: record.config.minPairs, maxPairs: record.config.maxPairs,
    openingsSha: record.config.openings?.sha256 ?? null, openingsCount: record.config.openings?.count ?? null,
    sprt: record.config.sprt,
  }));
  const pinsConsistent = pins.every(pin => canonical(pin) === canonical(pins[0]));
  const sameBinaryOk = pins.every(pin => pin.baselineSha && pin.baselineSha === pin.candidateSha);
  if (openings) {
    const loadedSha = sha256(JSON.stringify(openings));
    if (pins.some(pin => pin.openingsSha !== loadedSha || pin.openingsCount !== openings.length))
      throw new Error('opening list does not match the shard pin');
  } else if (records.some(({ record }) => record.config.openings?.count === undefined)) {
    throw new Error('opening list required');
  }
  const perShardExpected = expectedPairs !== null && shards.length
    ? (Number.isInteger(expectedPairs / shards.length) ? expectedPairs / shards.length : null) : null;
  if (expectedPairs !== null && perShardExpected === null)
    throw new Error('expectedPairs must divide evenly across shards');
  let fixedSampleOk = true;
  const timeLossByShard = [];
  const allPairs = [];
  const pairScores = [];
  const clusters = new Map();
  for (const { record } of records) {
    const config = record.config;
    if (openings) validateSchedule(record.pairs, openings, config.seed, config.maxPairs);
    if (requireFixedSample && (config.minPairs !== config.maxPairs || record.pairs.length !== config.maxPairs))
      fixedSampleOk = false;
    if (perShardExpected !== null && record.pairs.length !== perShardExpected)
      throw new Error(`shard seed ${config.seed} has ${record.pairs.length} pairs, expected ${perShardExpected}`);
    let timeLoss = 0;
    for (const pair of record.pairs) {
      if (!Array.isArray(pair.games) || pair.games.length !== 2)
        throw new Error('expected two games in pair at seed ' + config.seed);
      for (const game of pair.games) timeLoss += gameTimeLoss(game, pair.index);
      const points = candidatePoints(pair.games[0]) + candidatePoints(pair.games[1]);
      pairScores.push(points);
      allPairs.push(pair);
      let root;
      try { root = openingRoot(pair.opening); } catch { throw new Error('invalid pair opening at seed ' + config.seed); }
      if (!clusters.has(root)) clusters.set(root, []);
      clusters.get(root).push(points);
    }
    timeLossByShard.push(timeLoss);
  }
  const totalPairs = allPairs.length;
  const totalTimeLoss = timeLossByShard.reduce((a, b) => a + b, 0);
  const clusterSizes = [...clusters.values()].map(c => c.length);
  const equalClustersOk = clusterSizes.length > 0 && clusterSizes.every(n => n === shards.length);
  const pairCountOk = expectedPairs === null || totalPairs === expectedPairs;
  const openingCountOk = expectedOpenings === null || clusters.size === expectedOpenings;
  const pooled = summarizeSearchSprt(allPairs, pins[0].sprt);
  const cluster = clusterBootstrap([...clusters.values()], { resamples, seed: clusterSeed });
  const gates = {
    pairCountOk, openingCountOk, pinsConsistent, seedsUnique,
    sameBinaryOk: !requireSameBinary || sameBinaryOk,
    fixedSampleOk: !requireFixedSample || fixedSampleOk,
    equalClustersOk: !requireEqualClusters || equalClustersOk,
    timeLossOk: !requireZeroTimeLoss || totalTimeLoss === 0,
  };
  if (minLower95 !== null) gates.pooledLower95Ok = pooled.bootstrap.elo95[0] > minLower95;
  if (clusterMinLower95 !== null) gates.clusterLower95Ok = cluster.elo95[0] > clusterMinLower95;
  return {
    schema: 'tritium-xenon-campaign-analysis-v1',
    generatedAt: new Date().toISOString(),
    shards: shards.map((entry, i) => ({
      file: entry.path ? basename(entry.path) : null, sha256: entry.sha256 ?? null,
      seed: records[i].record.config.seed, pairs: records[i].record.pairs.length,
      timeLossGames: timeLossByShard[i],
    })),
    totalPairs, shardCount: shards.length, timeLossGames: totalTimeLoss,
    pins: pins[0], pinsConsistent, seedsUnique, sameBinaryOk, fixedSampleOk, equalClustersOk,
    expected: { pairs: expectedPairs, shards: expectedShards, openings: expectedOpenings },
    thresholds: { minLower95, clusterMinLower95, requireZeroTimeLoss, requireFixedSample, requireEqualClusters, requireSameBinary },
    openings: { clusters: clusters.size, pairsPerCluster: cluster.pairsPerCluster },
    pooled, cluster, gates, pass: Object.values(gates).every(Boolean),
  };
}

function parseArgs(argv) {
  const a = {
    shards: [], openings: null, out: null, expectedPairs: null, expectedShards: null,
    expectedOpenings: null, minLower95: null, clusterMinLower95: null,
    requireZeroTimeLoss: false, requireFixedSample: false, requireEqualClusters: false,
    requireSameBinary: false, resamples: 10000, clusterSeed: 1927, gate: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--help') { a.help = true; continue; }
    if (key === '--require-zero-time-loss') { a.requireZeroTimeLoss = true; continue; }
    if (key === '--require-fixed-sample') { a.requireFixedSample = true; continue; }
    if (key === '--require-equal-clusters') { a.requireEqualClusters = true; continue; }
    if (key === '--require-same-binary') { a.requireSameBinary = true; continue; }
    if (key === '--gate') { a.gate = true; continue; }
    const value = argv[++i];
    if (!key.startsWith('--') || value === undefined || value.startsWith('--'))
      throw new Error('expected --option value: ' + key);
    if (key === '--shard') a.shards.push(value);
    else if (key === '--openings') a.openings = value;
    else if (key === '--out') a.out = value;
    else if (key === '--expected-pairs') a.expectedPairs = Number(value);
    else if (key === '--expected-shards') a.expectedShards = Number(value);
    else if (key === '--expected-openings') a.expectedOpenings = Number(value);
    else if (key === '--min-lower-95') a.minLower95 = Number(value);
    else if (key === '--cluster-min-lower-95') a.clusterMinLower95 = Number(value);
    else if (key === '--resamples') a.resamples = Number(value);
    else if (key === '--cluster-seed') a.clusterSeed = Number(value);
    else throw new Error('unknown option ' + key);
  }
  if (!a.help && !a.shards.length) throw new Error('at least one --shard is required');
  return a;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log([
      'Validate and pool fixed-sample search_sprt shards for the Xenon campaign.',
      '  node tools/xenon_campaign_analysis.mjs --shard one.json --shard two.json ...',
      '    [--openings BENCHMARKS/xenon_validation_2026-12-30/openings.json]',
      '    [--expected-pairs 8000 --expected-shards 8 --expected-openings 1000]',
      '    [--min-lower-95 0] [--cluster-min-lower-95 0]',
      '    [--require-zero-time-loss] [--require-fixed-sample] [--require-equal-clusters]',
      '    [--require-same-binary] [--resamples 10000] [--cluster-seed 1927]',
      '    [--out summary.json] [--gate]',
      '',
      'The pooled interval uses summarizeSearchSprt (paired bootstrap, LCG seed 1927).',
      'The cluster interval resamples whole opening roots, preserving all pairs per root.',
      '--gate makes the exit code non-zero when a configured check fails.',
    ].join('\n'));
    return;
  }
  const entries = args.shards.map(file => {
    const bytes = readFileSync(file);
    return { path: resolve(file), sha256: sha256(bytes), record: JSON.parse(bytes.toString('utf8')) };
  });
  const openingsPath = args.openings ?? entries[0].record.config?.openings?.path;
  if (!openingsPath) throw new Error('--openings is required when the shard does not carry a path');
  const openings = loadOpenings(openingsPath);
  const result = analyzeShards(entries, {
    openings,
    expectedPairs: args.expectedPairs, expectedShards: args.expectedShards,
    expectedOpenings: args.expectedOpenings, minLower95: args.minLower95,
    clusterMinLower95: args.clusterMinLower95, requireZeroTimeLoss: args.requireZeroTimeLoss,
    requireFixedSample: args.requireFixedSample, requireEqualClusters: args.requireEqualClusters,
    requireSameBinary: args.requireSameBinary, resamples: args.resamples, clusterSeed: args.clusterSeed,
  });
  result.openings.path = resolve(openingsPath);
  result.openings.sha256 = sha256(JSON.stringify(openings));
  const text = JSON.stringify(result, null, 2) + '\n';
  if (args.out) writeFileSync(resolve(args.out), text);
  else process.stdout.write(text);
  if (args.gate && !result.pass) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error('xenon_campaign_analysis: ' + (error?.message ?? error)); process.exitCode = 1; });
}
