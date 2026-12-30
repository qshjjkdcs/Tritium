#!/usr/bin/env node
// Post-hoc clock-use audit for archived clock-mode search_sprt records.
// Reconstructs charged thinking time per engine from remainingMs, increments
// and the number of legal moves made by each colour. Descriptive only.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const SPRT_SCHEMA = 'tritium-search-sprt-v1';
const elo = p => p <= 0 ? -Infinity : p >= 1 ? Infinity : 400 * Math.log10(p / (1 - p));
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  return n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
};

export function analyzeClockUse(records) {
  if (!Array.isArray(records) || !records.length) throw new Error('no shard records');
  let baseMs = null, incMs = null;
  const counts = [0, 0, 0, 0, 0];
  const totals = { pairs: 0, games: 0, movesA: 0, movesB: 0, usedMsA: 0, usedMsB: 0 };
  const byPairScore = {}, byGameResult = {};
  const pairDiffs = [], pairScores = [], shards = [];
  for (const record of records) {
    if (record?.schema !== SPRT_SCHEMA || !Array.isArray(record.pairs) || !record.config?.clock)
      throw new Error('expected a clock-mode ' + SPRT_SCHEMA + ' record');
    const clock = record.config.clock;
    if (!Number.isFinite(clock.baseMs) || !Number.isFinite(clock.incMs) || clock.baseMs <= 0 || clock.incMs < 0)
      throw new Error('invalid clock');
    if (baseMs === null) { baseMs = clock.baseMs; incMs = clock.incMs; }
    else if (baseMs !== clock.baseMs || incMs !== clock.incMs) throw new Error('mixed clocks');
    const shard = { seed: record.config.seed ?? null, pairs: 0, games: 0, counts: [0, 0, 0, 0, 0],
      movesA: 0, movesB: 0, usedMsA: 0, usedMsB: 0 };
    let shardDiff = 0;
    for (const pair of record.pairs) {
      if (!pair.opening?.startsWith('startpos moves ')) throw new Error('expected a startpos opening');
      const openingMoves = pair.opening.slice('startpos moves '.length).trim().split(/\s+/).filter(Boolean);
      const first = openingMoves.length % 2 === 0 ? 'w' : 'b';
      let pairPoints = 0, pairUsedA = 0, pairUsedB = 0;
      for (const game of pair.games) {
        if (!game || !Array.isArray(game.moves) || game.plies !== game.moves.length)
          throw new Error('game moves/plies mismatch');
        if (game.reason === 'time-loss') throw new Error('clock reconstruction excludes time-loss games');
        if (!game.remainingMs || !Number.isFinite(game.remainingMs.w) || !Number.isFinite(game.remainingMs.b))
          throw new Error('missing remainingMs');
        const firstMoves = Math.ceil(game.plies / 2), secondMoves = Math.floor(game.plies / 2);
        const movesW = first === 'w' ? firstMoves : secondMoves;
        const movesB = first === 'b' ? firstMoves : secondMoves;
        const usedW = baseMs + incMs * movesW - game.remainingMs.w;
        const usedB = baseMs + incMs * movesB - game.remainingMs.b;
        if (usedW < 0 || usedB < 0) throw new Error('negative reconstructed clock use');
        const usedA = game.aIsWhite ? usedW : usedB;
        const usedByB = game.aIsWhite ? usedB : usedW;
        const movesByA = game.aIsWhite ? movesW : movesB;
        const movesByB = game.aIsWhite ? movesB : movesW;
        let points;
        if (game.result === '1/2-1/2') points = 0.5;
        else if (game.result === '1-0') points = game.aIsWhite ? 0 : 1;
        else if (game.result === '0-1') points = game.aIsWhite ? 1 : 0;
        else throw new Error('invalid result');
        pairPoints += points;
        pairUsedA += usedA; pairUsedB += usedByB;
        shard.games++; shard.movesA += movesByA; shard.movesB += movesByB;
        shard.usedMsA += usedA; shard.usedMsB += usedByB;
        const resultKey = points === 1 ? 'B-win' : points === 0 ? 'B-loss' : 'draw';
        const gr = byGameResult[resultKey] ??= { games: 0, usedMsA: 0, usedMsB: 0 };
        gr.games++; gr.usedMsA += usedA; gr.usedMsB += usedByB;
      }
      const bucket = pairPoints * 2;
      if (!Number.isInteger(bucket) || bucket < 0 || bucket > 4) throw new Error('invalid pair score');
      shard.counts[bucket]++; shard.pairs++; counts[bucket]++;
      pairScores.push(pairPoints);
      pairDiffs.push(pairUsedB - pairUsedA);
      shardDiff += pairUsedB - pairUsedA;
      const ps = byPairScore[bucket] ??= { pairs: 0, usedMsA: 0, usedMsB: 0 };
      ps.pairs++; ps.usedMsA += pairUsedA; ps.usedMsB += pairUsedB;
    }
    shard.score = shard.counts.reduce((sum, count, i) => sum + count * i / 2, 0) / (2 * shard.pairs);
    shard.elo = elo(shard.score);
    shard.meanPairDiffMs = shardDiff / shard.pairs;
    shards.push(shard);
    totals.pairs += shard.pairs; totals.games += shard.games;
    totals.movesA += shard.movesA; totals.movesB += shard.movesB;
    totals.usedMsA += shard.usedMsA; totals.usedMsB += shard.usedMsB;
  }
  const labels = ['0', '0.5', '1', '1.5', '2'];
  for (const key of Object.keys(byGameResult)) {
    const gr = byGameResult[key];
    byGameResult[key] = { games: gr.games, meanUsedA: gr.usedMsA / gr.games,
      meanUsedB: gr.usedMsB / gr.games, meanDiffMs: (gr.usedMsB - gr.usedMsA) / gr.games };
  }
  for (const [bucket, ps] of Object.entries(byPairScore))
    byPairScore[bucket] = { label: labels[bucket], pairs: ps.pairs,
      meanUsedA: ps.usedMsA / (2 * ps.pairs), meanUsedB: ps.usedMsB / (2 * ps.pairs),
      meanDiffMs: (ps.usedMsB - ps.usedMsA) / (2 * ps.pairs) };
  const pairCount = pairScores.length;
  const score = counts.reduce((sum, count, i) => sum + count * i / 2, 0) / (2 * pairCount);
  const diffs = [...pairDiffs].sort((a, b) => a - b);
  const md = mean(pairDiffs);
  const sd = pairCount > 1
    ? Math.sqrt(pairDiffs.reduce((sum, x) => sum + (x - md) ** 2, 0) / (pairCount - 1)) : 0;
  const ordered = pairDiffs.map((diff, i) => [diff, pairScores[i]]).sort((a, b) => a[0] - b[0]);
  const quartiles = [];
  if (pairCount >= 4) for (let q = 0; q < 4; q++) {
    const part = ordered.slice(Math.floor(q * pairCount / 4), Math.floor((q + 1) * pairCount / 4));
    quartiles.push({ quartile: q + 1, pairs: part.length, minDiffMs: part[0][0],
      maxDiffMs: part[part.length - 1][0], meanDiffMs: mean(part.map(x => x[0])),
      score: mean(part.map(x => x[1])) });
  }
  return {
    schema: 'tritium-xenon-campaign-time-audit-v1',
    note: 'Post-hoc clock reconstruction from archived game records; descriptive, not a pre-registered endpoint.',
    clock: { baseMs, incMs }, shards, totals, counts, score, elo: elo(score),
    perGameMs: { usedA: totals.usedMsA / totals.games, usedB: totals.usedMsB / totals.games,
      movesA: totals.movesA / totals.games, movesB: totals.movesB / totals.games },
    pairTimeDifferenceMs: { mean: md, sd, median: median(pairDiffs), min: diffs[0], max: diffs[diffs.length - 1],
      ci95: [md - 1.96 * sd / Math.sqrt(pairCount), md + 1.96 * sd / Math.sqrt(pairCount)],
      pairsBUsedMore: pairDiffs.filter(x => x > 0).length, pairsAUsedMore: pairDiffs.filter(x => x < 0).length,
      equal: pairDiffs.filter(x => x === 0).length },
    byGameResult, byPairScore, timeDiffQuartiles: quartiles,
  };
}

function parseArgs(argv) {
  const a = { shards: [], out: null };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--help') { a.help = true; continue; }
    const value = argv[++i];
    if (!key.startsWith('--') || value === undefined || value.startsWith('--'))
      throw new Error('expected --option value: ' + key);
    if (key === '--shard') a.shards.push(value);
    else if (key === '--out') a.out = value;
    else throw new Error('unknown option ' + key);
  }
  return a;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (a.help) {
    console.log('usage: node tools/xenon_campaign_time_audit.mjs --shard one.json [--shard two.json ...] [--out audit.json]');
    return;
  }
  if (!a.shards.length) throw new Error('at least one --shard is required');
  const records = a.shards.map(path => JSON.parse(readFileSync(path, 'utf8')));
  const report = analyzeClockUse(records);
  const text = JSON.stringify(report, null, 2) + '\n';
  if (a.out) writeFileSync(resolve(a.out), text); else process.stdout.write(text);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error('xenon_campaign_time_audit: ' + (error?.message ?? error)); process.exitCode = 1; });
}
