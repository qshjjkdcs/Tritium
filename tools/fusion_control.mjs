// The slider sets a ceiling. An explicit CLI fraction can only lower it.
export function cudaVramFraction(gpuPct, override = '') {
  if (!override) return gpuPct / 100;
  const fraction = Number(override);
  if (!(fraction > 0 && fraction <= 1)) {
    throw new Error('--vram-fraction must be in (0,1]');
  }
  return Math.min(gpuPct / 100, fraction);
}

export function confirmedCudaVramFraction(metrics, requested) {
  return requested > 0 && metrics?.backend === 'cuda' &&
    metrics.vramLimitEnforced === true && metrics.vramFraction === requested
    ? requested : null;
}

// A lane starts a whole self-play game (movetime 50ms, up to 200 plies).
// Spawning a fresh lane just before the run deadline leaves a game running
// long after the budget ends, so the parent never reaches its completed state.
export const MIN_LANE_SPAWN_REMAINING_MS = 30000;
export function canSpawnLane(remainingMs) { return remainingMs > MIN_LANE_SPAWN_REMAINING_MS; }

// Each lane searches on one logical CPU. Admission changes only between games.
export function laneController(threads, target, capacity) {
  const limit = Math.min(32, Math.max(capacity, Math.ceil(threads * target / 100) + 5));
  const bound = n => Math.max(1, Math.min(limit, n));
  let lanes = bound(Math.ceil(threads * target / 100) + 1);
  let average = null, last = null;
  return (sample, stage, now) => {
    // Do NOT park a lane just because the cycle entered labelling/validation.
    // A fixed reservation guessed the child's CPU cost and repeatedly caused
    // 4-10 point dips when validation used less than a full core (or started
    // slowly).  The closed loop below measures the real effect of every child
    // and lets lanes recover immediately; `stage` is reported for diagnostics.
    if (last === null) last = now;
    if (Number.isFinite(sample)) {
      average = average === null ? sample : average + 0.25 * (sample - average);
      // Allow in-flight searches to drain before closing more lanes.  Park
      // only at sustained saturation (>99 for 95 target): parking at >98
      // caused the measured 2.5 s sub-90% dips while lanes were still busy.
      // Start adding at 94 (not 93) and react faster below 92.
      // 525 ms / +2 at <90 was tested and caused a label-search timeout:
      // too many lanes starved the cycle. 1050 ms and +2 only below 87 gives
      // the verified tuned result (mean 96.96, >=90 94.5%, clean completion).
      if (now - last >= (average < target - 3 ? 1050 : 2800)) {
        if (average < target - 1) lanes = bound(lanes + (average < target - 8 ? 2 : 1));
        else if (average > target + 4) lanes = bound(lanes - 1);
        last = now;
      }
    }
    return { lanes, limit, reserve: 0, stage, target, average };
  };
}
