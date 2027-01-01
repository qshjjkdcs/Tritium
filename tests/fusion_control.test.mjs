import assert from 'node:assert/strict';
import test from 'node:test';
import { laneController, canSpawnLane, MIN_LANE_SPAWN_REMAINING_MS,
  cudaVramFraction, confirmedCudaVramFraction } from '../tools/fusion_control.mjs';

test('CUDA allocator fraction follows the GPU slider and allows a stricter override', () => {
  assert.equal(cudaVramFraction(80), 0.8);
  assert.equal(cudaVramFraction(50, '0.25'), 0.25);
  assert.equal(cudaVramFraction(50, '0.75'), 0.5);
  assert.equal(cudaVramFraction(0, '0.75'), 0);
  for (const invalid of ['0', '-0.5', '1.1', 'NaN', 'Infinity']) {
    assert.throws(() => cudaVramFraction(50, invalid), /--vram-fraction/);
  }
});

test('only matching CUDA trainer telemetry confirms the allocator fraction', () => {
  const cuda = { backend: 'cuda', vramLimitEnforced: true, vramFraction: 0.5 };
  assert.equal(confirmedCudaVramFraction(cuda, 0.5), 0.5);
  assert.equal(confirmedCudaVramFraction(cuda, 0.4), null);
  assert.equal(confirmedCudaVramFraction(cuda, null), null);
  assert.equal(confirmedCudaVramFraction({ ...cuda, backend: 'cpu' }, 0.5), null);
  assert.equal(confirmedCudaVramFraction({ ...cuda, backend: 'xpu' }, 0.5), null);
  assert.equal(confirmedCudaVramFraction({ ...cuda, vramLimitEnforced: false }, 0.5), null);
  assert.equal(confirmedCudaVramFraction(undefined, 0.5), null);
});

test('no fresh lanes near the run deadline (prevents post-budget tail games)', () => {
  assert.equal(canSpawnLane(MIN_LANE_SPAWN_REMAINING_MS), false);
  assert.equal(canSpawnLane(1200), false);
  assert.equal(canSpawnLane(MIN_LANE_SPAWN_REMAINING_MS + 1), true);
  assert.equal(canSpawnLane(60000), true);
});

test('95% startup, hysteresis and stage transitions', () => {
  const update = laneController(24, 95, 24);
  assert.equal(update(null, 'selfplay', 0).lanes, 24);
  for (let t = 350; t <= 7000; t += 350)
    assert.equal(update(t % 700 ? 94 : 97, 'selfplay', t).lanes, 24);
  // Stage names alone must not park lanes: the measured CPU cost of the
  // validation/labelling child decides whether a lane is actually free.
  assert.equal(update(96, 'labelling', 7350).lanes, 24);
  assert.equal(update(96, 'engine-validation', 7700).lanes, 24);
  assert.equal(update(96, 'training', 8050).lanes, 24);
});

test('validation CPU dips recover by measured feedback (no stage reservation)', () => {
  const update = laneController(24, 95, 24);
  for (let t = 0; t <= 7000; t += 350) update(t % 700 ? 94 : 97, 'selfplay', t);
  let r = update(96, 'engine-validation', 7350);
  assert.equal(r.lanes, 24);
  for (let t = 7700; t <= 12000; t += 350) r = update(80, 'engine-validation', t);
  assert.ok(r.lanes > 24, 'validation dip should add lanes from feedback (was ' + r.lanes + ')');
  assert.equal(r.reserve, 0);
});

test('sustained errors trigger bounded adjustment, recovery and saturation', () => {
  const update = laneController(24, 95, 24);
  let n = update(100, 'training', 0).lanes;
  for (let t = 350; t <= 90000; t += 350) {
    const next = update(100, 'training', t);
    assert.ok(next.lanes >= 1 && n - next.lanes <= 1);
    n = next.lanes;
  }
  assert.equal(n, 1);
  for (let t = 90300; t <= 160000; t += 350) {
    const next = update(40, 'training', t);
    assert.ok(next.lanes <= next.limit && next.lanes - n <= 2);
    n = next.lanes;
  }
  assert.equal(n, 28);
  assert.equal(update(null, 'training', 170000).lanes, n);
  assert.equal(laneController(128, 95, 32)(null, 'training', 0).lanes, 32);
});
