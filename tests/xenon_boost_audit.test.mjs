import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeSearches } from '../tools/xenon_boost_audit.mjs';

const decision = overrides => ({
  depth: 5, scoreCp: 0, stability: 0, swingCp: 0, boost: false, reason: 'none',
  elapsedMs: 0, baseMs: 10, thresholdMs: 10, maxMs: 390, mode: 'Boost', ...overrides,
});

test('boost audit classifies redundant, effective, and overrun decisions', () => {
  const searches = [
    [
      decision({ depth: 4, boost: true, reason: 'close', elapsedMs: 12, baseMs: 10, thresholdMs: 15 }),
      decision({ depth: 5, elapsedMs: 16, baseMs: 12, thresholdMs: 12 }),
    ],
    [decision({ depth: 5, boost: true, reason: 'close', elapsedMs: 16, baseMs: 10, thresholdMs: 15 })],
    [decision({ depth: 6, boost: true, reason: 'swing', elapsedMs: 8, baseMs: 10, thresholdMs: 15 })],
    [decision({ depth: 6, boost: true, reason: 'close', elapsedMs: 11, baseMs: 10, thresholdMs: 15 })],
  ];
  const s = summarizeSearches(searches);
  assert.equal(s.searchesWithDecisions, 4);
  assert.equal(s.searchesWithBoost, 4);
  assert.equal(s.searchesWithEffectiveBoost, 2);
  assert.equal(s.decisions, 5);
  assert.equal(s.boosts, 4);
  assert.equal(s.closeBoosts, 3);
  assert.equal(s.swingBoosts, 1);
  assert.equal(s.redundantBoosts, 1);
  assert.equal(s.effectiveBoosts, 2);
  assert.equal(s.overrunBoosts, 1);
  assert.equal(s.effectiveBoostsWithNextDepth, 1);
  assert.deepEqual(s.byDepth['4'], { decisions: 1, boosts: 1, effective: 1 });
  assert.deepEqual(s.byDepth['5'], { decisions: 2, boosts: 1, effective: 0 });
  assert.deepEqual(s.byDepth['6'], { decisions: 2, boosts: 2, effective: 1 });
  assert.deepEqual(s.byReason.close, { boosts: 3, redundant: 0, effective: 2, overrun: 1 });
  assert.deepEqual(s.byReason.swing, { boosts: 1, redundant: 1, effective: 0, overrun: 0 });
  assert.equal(s.thresholdStops, 2);
  assert.equal(s.stopsWithActiveBoost, 1);
  assert.equal(s.unboostedStops, 1);
  assert.equal(s.memory4WouldContinue, 1);
  assert.equal(s.memory4WouldStillStop, 0);
  assert.equal(s.endedOtherwise, 2);
});
