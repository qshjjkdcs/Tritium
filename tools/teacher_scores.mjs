// Multi-teacher distillation helpers (Training Acceleration Prompt Â§2.3).
//
// Different teachers report scores from the side-to-move perspective and use
// different mate encodings. These helpers normalise everything to the WHITE
// perspective in centipawns, convert to WDL probabilities, and measure
// agreement so disagreement can request deeper labels instead of ensembling
// every sample.

export const MATE_BASE = 100000;

export function sideMultiplier(sideToMove) { return sideToMove === 'b' ? -1 : 1; }

// {cp, mate, sideToMove} -> white-perspective centipawns.
// mate is a signed count of plies (positive = side to move mates).
export function scoreToWhiteCp({ cp = 0, mate = null, sideToMove = 'w' } = {}) {
  if (mate !== null && mate !== undefined && Number(mate) !== 0) {
    const m = Math.trunc(Number(mate));
    const magnitude = MATE_BASE - Math.min(Math.abs(m), 1000);
    return sideMultiplier(sideToMove) * (m > 0 ? magnitude : -magnitude);
  }
  return sideMultiplier(sideToMove) * (Number(cp) || 0);
}

// Logistic WDL from white-perspective centipawns (draw probability via logistic
// around 0; mate scores are forced wins/losses).
export function wdlFromWhiteCp(cp) {
  if (cp >= MATE_BASE - 1000) return { win: 1, draw: 0, loss: 0 };
  if (cp <= -(MATE_BASE - 1000)) return { win: 0, draw: 0, loss: 1 };
  // Same heuristic as Tritium's evaluator wdlFromScore (k=1/300, t=300*ln3).
  const k = 1 / 300, t = 300 * Math.log(3);
  const w = 1 / (1 + Math.exp(-k * (cp - t)));
  const l = 1 / (1 + Math.exp(k * (cp + t)));
  const d = Math.max(0, 1 - w - l);
  const sum = w + d + l;
  return { win: w / sum, draw: d / sum, loss: l / sum };
}

// Agreement of two teacher scores for the same position (white perspective).
export function compareTeachers(a, b, { toleranceCp = 50 } = {}) {
  if (!Number.isSafeInteger(a.length) || a.length < 0 || a.length !== b.length)
    throw new RangeError('Teacher scores must have equal lengths');
  if (!Number.isFinite(toleranceCp) || toleranceCp < 0)
    throw new RangeError('Expected a finite nonnegative tolerance');
  const n = a.length;
  let agree = 0, total = 0;
  const disagree = [];
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(a[i]) || !Number.isFinite(b[i]))
      throw new RangeError('Expected finite teacher scores');
    const d = Math.abs(a[i] - b[i]);
    total += d;
    if (!Number.isFinite(total)) throw new RangeError('Teacher difference overflow');
    if (d <= toleranceCp) agree++;
    else disagree.push({ i, a: a[i], b: b[i], diff: d });
  }
  return { n, agree, disagree: disagree.length, agreeRate: n ? agree / n : 0,
           meanAbsDiff: n ? total / n : 0, disagreed: disagree };
}
