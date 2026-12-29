import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pentanomial, sprtPentanomial, expectedScore } from '../tools/bench_stats.mjs';
import { loadOpenings, parseOverrides, validateSchedule, summarizeSearchSprt, isClockMode } from '../tools/search_sprt.mjs';
import { chargeClock } from '../tools/uci_match.mjs';

const fromCounts = counts => counts.flatMap((n, bucket) => Array(n).fill(bucket / 2));

test('clock mode is opt-in only and direct callers may omit clockBase', () => {
  assert.equal(isClockMode({}), false);
  assert.equal(isClockMode({ clockBase: null }), false);
  assert.equal(isClockMode({ clockBase: 500, clockInc: 5 }), true);
});

test('clock charging deducts elapsed time and awards increment only after a completed move', () => {
  assert.deepEqual(chargeClock(1000, 250, 50), { remainingMs: 800, flagged: false });
  assert.deepEqual(chargeClock(1000, 1000, 50), { remainingMs: 0, flagged: true });
  assert.deepEqual(chargeClock(1000, 1200, 50), { remainingMs: 0, flagged: true });
  assert.deepEqual(chargeClock(1000, -100, 0), { remainingMs: 1000, flagged: false });
});

test('pentanomial summary preserves paired outcomes', () => {
  const counts = [20, 180, 600, 180, 20];
  const scores = fromCounts(counts);
  const summary = pentanomial(scores);
  assert.deepEqual(summary.counts, counts);
  assert.equal(summary.pairs, 1000);
  assert.equal(summary.games, 2000);
  assert.ok(Math.abs(summary.score - 0.5) < 1e-12);
  assert.ok(Math.abs(summary.elo) < 1e-9);
  assert.equal(pentanomial([]).pairs, 0);
  assert.throws(() => pentanomial([1, 3]), /pair score/);
  assert.throws(() => pentanomial([0, NaN]), /pair score/);
});

test('generalized paired SPRT accepts a clear winner and rejects a clear loser', () => {
  const better = fromCounts([20, 180, 500, 260, 40]);
  const worse = fromCounts([40, 260, 500, 180, 20]);
  const pass = sprtPentanomial(better, { elo0: 0, elo1: 5 });
  const fail = sprtPentanomial(worse, { elo0: 0, elo1: 5 });
  assert.equal(pass.decision, 'accept-h1');
  assert.ok(pass.llr >= pass.upper);
  assert.equal(fail.decision, 'accept-h0');
  assert.ok(fail.llr <= fail.lower);
});

test('small or balanced paired samples continue and stay finite', () => {
  for (const scores of [[], [0], [1], [0, 2], [0.5, 1, 1.5], fromCounts([1, 3, 6, 4, 1])]) {
    const result = sprtPentanomial(scores, { elo0: -1.5, elo1: 1.5 });
    assert.equal(result.decision, 'continue');
    assert.ok(Number.isFinite(result.llr));
    assert.ok(result.llr > result.lower && result.llr < result.upper);
  }
});

test('paired SPRT validates hypotheses and probabilities', () => {
  assert.ok(Math.abs(expectedScore(0) - 0.5) < 1e-15);
  assert.ok(Math.abs(expectedScore(400) - 10 / 11) < 1e-12);
  assert.throws(() => sprtPentanomial([1], { elo0: 5, elo1: 0 }), /elo0 < elo1/);
  assert.throws(() => sprtPentanomial([1], { alpha: 0 }), /alpha\/beta/);
  assert.throws(() => sprtPentanomial([1], { beta: 0.5 }), /alpha\/beta/);
  assert.throws(() => sprtPentanomial([1], { pseudocount: -1 }), /pseudocount/);
});

test('opening loader accepts both repository formats', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tritium-openings-'));
  try {
    const txt = join(dir, 'openings.txt');
    const json = join(dir, 'openings.json');
    writeFileSync(txt, '# comment\nstartpos moves e2e4 e7e5\nfen 4k3/8/8/8/8/8/8/4K3 w - - 0 1\n');
    writeFileSync(json, JSON.stringify([{ opening: 'startpos moves d2d4 d7d5' }]));
    assert.equal(loadOpenings(txt).length, 2);
    assert.deepEqual(loadOpenings(json), ['startpos moves d2d4 d7d5']);
    writeFileSync(txt, 'not a position\n');
    assert.throws(() => loadOpenings(txt), /startpos\/fen/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('paired summary scores the candidate (engine B) and keeps pair correlation', () => {
  const pair = (first, second) =>
    [{ aIsWhite: true, result: first }, { aIsWhite: false, result: second }];
  const pairs = [
    { games: pair('1-0', '0-1') }, // candidate loses both
    { games: pair('0-1', '1-0') }, // candidate wins both
  ];
  const summary = summarizeSearchSprt(pairs, { elo0: -1.5, elo1: 1.5 });
  assert.deepEqual(summary.counts, [1, 0, 0, 0, 1]);
  assert.equal(summary.pairs, 2);
  assert.equal(summary.score, 0.5);
  assert.equal(summary.decision, 'continue');
});

test('tuning parameter overrides are parsed per engine option', () => {
  assert.deepEqual(parseOverrides(['LmrBase=105', 'AspWindowStartDelta=15']),
    { LmrBase: '105', AspWindowStartDelta: '15' });
  assert.throws(() => parseOverrides(['missing-equals']), /NAME=VALUE/);
  assert.throws(() => parseOverrides(['=value']), /NAME=VALUE/);
});

test('SPRT rejects malformed pairs before scoring the candidate', () => {
  const white = { aIsWhite: true, result: '0-1' };
  const black = { aIsWhite: false, result: '1-0' };
  for (const games of [[], [white], [white, white], [white, black, black],
                       [white, { result: '1-0' }], [{ ...white, aIsWhite: 1 }, black]]) {
    assert.throws(() => summarizeSearchSprt([{ games }], {}), /colour-reversed/);
  }
});

test('checkpoint must follow the pinned opening order and alternating first colour', () => {
  const openings = ['startpos', 'startpos moves e2e4'];
  const pairs = openings.map((_, index) => ({
    index, opening: openings[1 - index],
    games: [{ aIsWhite: !index }, { aIsWhite: !!index }],
  }));
  validateSchedule(pairs, openings, 2, 2);
  assert.throws(() => validateSchedule(pairs, openings, 2, 1), /pair count/);
  for (const bad of [pairs[0], { ...pairs[1], opening: openings[1] },
                     { ...pairs[1], games: pairs[0].games }]) {
    assert.throws(() => validateSchedule([pairs[0], bad], openings, 2, 2), /mismatch/);
  }
});
