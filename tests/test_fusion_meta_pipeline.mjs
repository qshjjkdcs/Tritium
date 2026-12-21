import assert from 'node:assert/strict';
import { splitOpponents, runMetaEpisode, metaTest, runMetaPipeline } from '../tools/fusion_meta_pipeline.mjs';

const opponents = [
  { id: 'a', style: 'aggressive', strength: 40, budget: 100 }, { id: 'b', style: 'solid', strength: 55, budget: 150 },
  { id: 'c', style: 'positional', strength: 65, budget: 200 }, { id: 'd', style: 'tactical', strength: 80, budget: 300 },
];
const split = splitOpponents(opponents, 0.25);
assert.ok(split.train.length && split.holdout.length, 'both splits non-empty');
assert.equal(new Set([...split.train, ...split.holdout].map(o => o.id)).size, opponents.length, 'all opponents used once');
assert.ok(split.holdout.every(h => !split.train.some(t => t.id === h.id)), 'disjoint splits');

// Synthetic "games": actual game score as a noisy linear function of strength gap.
const selfSkill = 70;
const play = ({ strength, game }) => Math.max(0, Math.min(1, 0.5 + (selfSkill - strength) / 100 + (game % 2 ? 0.03 : -0.03)));
const ep = await runMetaEpisode({ bands: split.train, play, maxGames: 80, target: 0.75 });
assert.equal(ep.schema, 'fusion-meta-pipeline-v1');
assert.ok(ep.games >= 1 && ep.games <= 80, 'episode games bounded');
assert.equal(ep.trace.length, ep.games, 'trace complete');
assert.ok(ep.trace.every(t => t.score >= 0 && t.score <= 1), 'scores valid');

const test = await metaTest({ holdoutBands: split.holdout, play, gamesPerOpponent: 4 });
assert.equal(test.results.length, split.holdout.length, 'every held-out opponent evaluated');
assert.ok(test.results.every(r => r.games === 4), 'held-out games counted');
assert.ok(typeof test.meanHoldoutScore === 'number', 'holdout mean reported');

const run = await runMetaPipeline({ opponents, playTrain: play, playHoldout: play, episodes: 1, maxGames: 40, gamesPerOpponent: 2 });
assert.equal(run.kind, 'meta-pipeline-run');
assert.ok(run.episodes.length === 1 && run.metaTest.results.length === split.holdout.length);
assert.deepEqual(new Set(run.trainOpponents), new Set(split.train.map(o => o.id)));
console.log('fusion meta pipeline tests passed: disjoint split, episode adaptation, held-out meta-test, pipeline run');
