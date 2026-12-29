#!/usr/bin/env node
// Evaluate a pre-registered fixed-sample non-inferiority gate from a saved
// tritium-search-sprt-v1 record. This does not modify the record or promote.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { summarizeSearchSprt } from './search_sprt.mjs';

const SPRT_SCHEMA = 'tritium-search-sprt-v1';

export function evaluateCampaignGate(record, {
  expectedPairs = null, minLower95 = -Infinity, requireZeroTimeLoss = false,
} = {}) {
  if (!record || record.schema !== SPRT_SCHEMA || !Array.isArray(record.pairs))
    throw new Error('expected a ' + SPRT_SCHEMA + ' record with pairs');
  if (typeof minLower95 !== 'number' || Number.isNaN(minLower95))
    throw new Error('minLower95 must be a number');
  const elo95 = record.summary?.bootstrap?.elo95;
  if (!Array.isArray(elo95) || elo95.length !== 2 || elo95.some(x => !Number.isFinite(x)))
    throw new Error('record has no finite paired-bootstrap Elo interval');
  const pairs = record.pairs.length;
  if (pairs < 2) throw new Error('at least two pairs required');
  const observed = summarizeSearchSprt(record.pairs, record.config?.sprt);
  const actual = observed.bootstrap.elo95;
  if (observed.bootstrap.degenerate || actual.some((x, i) => !Number.isFinite(x) || x !== elo95[i]))
    throw new Error('degenerate or inconsistent paired-bootstrap interval');
  let timeLoss = 0;
  for (const [i, pair] of record.pairs.entries()) {
    if (pair.index !== i || pair.games[0].aIsWhite !== (i % 2 === 0)
        || typeof pair.opening !== 'string' || !pair.opening.trim())
      throw new Error('invalid scheduled pair ' + i);
    for (const game of pair.games) {
      const draw = game.result === '1/2-1/2';
      const allowed = draw ? ['stalemate', 'material', 'repetition', 'fifty-move', 'ply-limit']
                           : ['checkmate', 'time-loss'];
      if (!allowed.includes(game.reason)) throw new Error('invalid game reason at pair ' + i);
      if (game.reason === 'time-loss') timeLoss++;
    }
  }
  const lower95 = elo95[0], upper95 = elo95[1];
  const pairCountOk = expectedPairs === null || pairs === expectedPairs;
  const lowerOk = lower95 > minLower95;
  const timeOk = !requireZeroTimeLoss || timeLoss === 0;
  return {
    pairs, expectedPairs, pairCountOk, elo: observed.elo,
    lower95, upper95, minLower95, lowerOk, timeLoss, requireZeroTimeLoss,
    timeOk, pass: pairCountOk && lowerOk && timeOk,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = { record: null, expectedPairs: null, minLower95: -Infinity,
    requireZeroTimeLoss: false };
  for (let i = 2; i < process.argv.length; i++) {
    const key = process.argv[i];
    if (key === '--require-zero-time-loss') { a.requireZeroTimeLoss = true; continue; }
    if (!key.startsWith('--') || i + 1 >= process.argv.length)
      throw new Error('expected --option value: ' + key);
    const name = key.slice(2).replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
    if (!(name in a)) throw new Error('unknown option ' + key);
    a[name] = name === 'record' ? process.argv[++i] : Number(process.argv[++i]);
  }
  if (!a.record) throw new Error('--record is required');
  const record = JSON.parse(readFileSync(a.record, 'utf8'));
  const result = evaluateCampaignGate(record, a);
  console.log(JSON.stringify(result, null, 2));
  if (!result.pass) process.exitCode = 1;
}
