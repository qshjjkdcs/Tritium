import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateCampaignGate } from '../tools/campaign_gate.mjs';

const record = (elo95, pairs = 2, reason = 'checkmate') => ({
  schema: 'tritium-search-sprt-v1', summary: { elo: 1, bootstrap: { elo95 } },
  pairs: Array.from({ length: pairs }, () => ({ games: [{ reason }, { reason }] })),
});

test('campaign gate enforces fixed pair count, lower bound and time losses', () => {
  const pass = evaluateCampaignGate(record([-14, 5]), {
    expectedPairs: 2, minLower95: -15, requireZeroTimeLoss: true,
  });
  assert.equal(pass.pass, true);
  assert.equal(pass.lowerOk, true);
  assert.equal(evaluateCampaignGate(record([-15, 5]), { minLower95: -15 }).pass, false);
  assert.equal(evaluateCampaignGate(record([-14, 5], 3), { expectedPairs: 2 }).pass, false);
  const loss = evaluateCampaignGate(record([-14, 5], 2, 'time-loss'), {
    minLower95: -15, requireZeroTimeLoss: true,
  });
  assert.equal(loss.pass, false);
  assert.equal(loss.timeLoss, 4);
  assert.throws(() => evaluateCampaignGate({ schema: 'wrong' }), /record/);
  assert.throws(() => evaluateCampaignGate(record([-14, NaN])), /interval/);
});
