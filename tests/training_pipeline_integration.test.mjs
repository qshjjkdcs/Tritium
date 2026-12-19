import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDataset } from '../tools/training_dataset.mjs';
import { curriculumWeights } from '../tools/curriculum_weights.mjs';
import { PrioritizedReplay } from '../tools/replay_priorities.mjs';
import { AdaptiveSearchAllocator } from '../tools/search_allocation.mjs';

const pgn = `[Event "t"]
[Result "1-0"]

1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0`;

test('training-acceleration v1 toolchain works together on a tiny dataset', () => {
  const ds = buildDataset(pgn, { valFrac: 0, testFrac: 0 });
  assert.equal(ds.records.length, 7);

  const cw = curriculumWeights(ds.records, { focus: { opening: 2 }, floor: 0.2 });
  assert.ok(Math.abs(cw.weights.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  assert.equal(cw.phaseCounts.opening, 7);

  const rng = (() => { let s = 42; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; })();
  const replay = new PrioritizedReplay({ uniformFraction: 0.1, rng });
  ds.records.forEach((r, i) => replay.add(r, 1 + i));
  const smp = replay.sample(4);
  assert.equal(smp.indices.length, 4);
  assert.ok(smp.weights.every(w => w > 0 && w <= 1));

  const alloc = new AdaptiveSearchAllocator({ rng });
  const cands = ds.records.map((r, i) => ({ key: r.key, uncertainty: i % 2 ? 0.9 : 0.1 }));
  const plan = alloc.allocate(cands, 4);
  assert.equal(plan.stats.deepened, 4);
  assert.equal(plan.assignments.filter(a => a.control).length, 1);
});
