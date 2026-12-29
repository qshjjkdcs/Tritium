import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateCampaignGate } from '../tools/campaign_gate.mjs';
import { summarizeSearchSprt } from '../tools/search_sprt.mjs';

function record() {
  const pairs = [true, false].map((aIsWhite, index) => ({
    index, opening: 'startpos',
    games: [
      { aIsWhite, result: '1-0', reason: 'checkmate' },
      { aIsWhite: !aIsWhite, result: '1/2-1/2', reason: 'repetition' },
    ],
  }));
  return { schema: 'tritium-search-sprt-v1', pairs, summary: summarizeSearchSprt(pairs) };
}

test('campaign gate enforces fixed count, strict lower bound and time losses', () => {
  const r = record();
  const lower = r.summary.bootstrap.elo95[0];
  const options = { expectedPairs: 2, minLower95: lower - 1, requireZeroTimeLoss: true };
  assert.equal(evaluateCampaignGate(r, options).pass, true);
  assert.equal(evaluateCampaignGate(r, { minLower95: lower }).pass, false);
  assert.equal(evaluateCampaignGate(r, { expectedPairs: 3 }).pass, false);
  r.pairs[0].games[0].reason = 'time-loss';
  const loss = evaluateCampaignGate(r, options);
  assert.equal(loss.pass, false);
  assert.equal(loss.timeLoss, 1);
  assert.throws(() => evaluateCampaignGate({ schema: 'wrong' }), /record/);
});

test('a cached interval cannot qualify empty, malformed or altered pairs', () => {
  for (const mutate of [
    r => { r.pairs = Array.from({ length: 256 }, () => ({ games: [] })); },
    r => { r.pairs[1].games.pop(); },
    r => { r.pairs[0].games[1].aIsWhite = true; },
    r => { r.pairs[1].index = 0; },
    r => { delete r.pairs[0].games[0].reason; },
    r => { r.pairs[0].games[0].result = '0-1'; },
    r => { r.summary.bootstrap.elo95[0] = NaN; },
    r => { r.summary.bootstrap.elo95 = [-10, 10]; },
    r => {
      r.pairs[0].games[0].result = '0-1';
      r.summary = summarizeSearchSprt(r.pairs);
    },
  ]) {
    const r = record();
    mutate(r);
    assert.throws(() => evaluateCampaignGate(r));
  }
});
