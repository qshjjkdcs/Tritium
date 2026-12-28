import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBenchOutput, summarizeBenchRuns, summarizeBenchComparison } from '../tools/bench_repeat.mjs';

test('bench output parser reads the final nodes/nps line', () => {
  assert.deepEqual(parseBenchOutput('info depth 2 score cp 1\n123 nodes 456 nps\n'),
    { line: '123 nodes 456 nps', nodes: 123, nps: 456 });
  assert.throws(() => parseBenchOutput('nothing useful'), /nodes.*nps/);
  assert.throws(() => parseBenchOutput('12 nodes abc nps'), /nodes.*nps/);
});

test('bench summary reports median and flags node inconsistency', () => {
  const odd = summarizeBenchRuns([{ nodes: 100, nps: 10 }, { nodes: 100, nps: 30 }, { nodes: 100, nps: 20 }]);
  assert.equal(odd.nodesConsistent, true);
  assert.equal(odd.nodes, 100);
  assert.equal(odd.npsMedian, 20);
  assert.equal(odd.npsMin, 10);
  assert.equal(odd.npsMax, 30);
  const even = summarizeBenchRuns([{ nodes: 100, nps: 10 }, { nodes: 101, nps: 20 }]);
  assert.equal(even.nodesConsistent, false);
  assert.equal(even.nodes, null);
  assert.equal(even.npsMedian, 15);
});

test('interleaved comparison reports median ratio and requires equal runs', () => {
  const a = summarizeBenchRuns([{ nodes: 100, nps: 10 }, { nodes: 100, nps: 30 }]);
  const b = summarizeBenchRuns([{ nodes: 100, nps: 20 }, { nodes: 100, nps: 20 }]);
  assert.deepEqual(summarizeBenchComparison(a, b), {
    runs: 2, currentMedianNps: 20, comparisonMedianNps: 20, medianRatio: 1, nodesConsistent: true,
  });
  assert.throws(() => summarizeBenchComparison(a, summarizeBenchRuns([{ nodes: 100, nps: 20 }])),
    /equal non-zero/);
});
