import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { analyzeShards, clusterBootstrap } from '../tools/xenon_campaign_analysis.mjs';
import { openingFor } from '../tools/match_rules.mjs';

const sha256 = data => createHash('sha256').update(data).digest('hex');
const openings = [
  'startpos moves e2e4 e7e5 g1f3 b8c6 f1b5 a7a6',
  'startpos moves d2d4 d7d5 c2c4 e7e6 b1c3 g8f6',
  'startpos moves c2c4 e7e5 g1f3 b8c6 b1c3 g8f6',
  'startpos moves g1f3 d7d5 d2d4 g8f6 c2c4 e7e6',
];

function shard(seed) {
  const pairs = [0, 1, 2, 3].map(i => ({
    index: i,
    opening: openingFor(openings, 2 * i, seed),
    games: [
      { aIsWhite: i % 2 === 0, result: '1/2-1/2', reason: 'repetition' },
      { aIsWhite: i % 2 !== 0, result: '1/2-1/2', reason: 'repetition' },
    ],
  }));
  return {
    schema: 'tritium-search-sprt-v1',
    config: {
      seed, maxPairs: 4, minPairs: 4, maxPlies: 120, movetime: 50,
      baseline: { sha256: 'a'.repeat(64) }, candidate: { sha256: 'a'.repeat(64) },
      evalA: null, evalB: null,
      optionsA: { Threads: 1, Hash: 64, MultiPV: 1 },
      optionsB: { Threads: 1, Hash: 64, MultiPV: 1, 'Xenon Mode': 'Maximum' },
      clock: { baseMs: 500, incMs: 5 },
      openings: { count: openings.length, sha256: sha256(JSON.stringify(openings)) },
      sprt: { elo0: 0, elo1: 5, alpha: 0.05, beta: 0.05, pseudocount: 0.1 },
    },
    pairs,
  };
}

test('campaign analysis validates and pools synthetic shards', () => {
  const entries = [5, 7].map(seed => ({ path: `shard-${seed}.json`, sha256: 'b'.repeat(64), record: shard(seed) }));
  const result = analyzeShards(entries, {
    openings, expectedPairs: 8, expectedShards: 2, expectedOpenings: 4,
    minLower95: -1, clusterMinLower95: -1, requireZeroTimeLoss: true,
    requireFixedSample: true, requireEqualClusters: true, requireSameBinary: true,
  });
  assert.equal(result.totalPairs, 8);
  assert.equal(result.shardCount, 2);
  assert.equal(result.timeLossGames, 0);
  assert.equal(result.pinsConsistent, true);
  assert.equal(result.seedsUnique, true);
  assert.equal(result.sameBinaryOk, true);
  assert.equal(result.openings.clusters, 4);
  assert.deepEqual(result.openings.pairsPerCluster, { min: 2, max: 2, mean: 2 });
  assert.deepEqual(result.pooled.counts, [0, 0, 8, 0, 0]);
  assert.equal(result.pooled.score, 0.5);
  assert.ok(Math.abs(result.pooled.elo) < 1e-12);
  assert.ok(result.cluster.elo95.every(value => Math.abs(value) < 1e-12));
  assert.equal(result.gates.pairCountOk, true);
  assert.equal(result.gates.equalClustersOk, true);
  assert.equal(result.gates.timeLossOk, true);
  assert.equal(result.gates.pooledLower95Ok, true);
  assert.equal(result.gates.clusterLower95Ok, true);
  assert.equal(result.pass, true);
});

test('opening-cluster bootstrap is deterministic and detects sampling spread', () => {
  const clusters = Array.from({ length: 100 }, (_, i) => i % 2 ? [2] : [0]);
  const a = clusterBootstrap(clusters, { resamples: 2000, seed: 1927 });
  const b = clusterBootstrap(clusters, { resamples: 2000, seed: 1927 });
  assert.deepEqual(a, b);
  assert.equal(a.clusters, 100);
  assert.deepEqual(a.pairsPerCluster, { min: 1, max: 1, mean: 1 });
  assert.ok(a.elo95[0] < 0 && a.elo95[1] > 0);
});
