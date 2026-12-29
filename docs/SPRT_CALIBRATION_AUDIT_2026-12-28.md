# SPRT calibration audit — 2026-12-28

Status: simulation audit (M-SR1, simulation component)
Scope: `sprtPentanomial` / `sprtPentanomialFromCounts` in `tools/bench_stats.mjs`

## What was checked

- Refactored `sprtPentanomial` to delegate to an incremental
  `sprtPentanomialFromCounts`; equivalence was unit-tested on several score
  arrays and option sets.
- Added deterministic Monte Carlo simulation in
  `tools/sprt_calibration.mjs`. Each game pair is sampled independently from
  five pair-score buckets produced by a fixed game win/draw/loss model. The
  draw rate is 0.5 unless noted; the null is 0 Elo and the alternative is the
  stated Elo. The pentanomial SPRT is evaluated after each pair with
  `elo0=0, elo1=5, alpha=0.05, beta=0.05, pseudocount=0.1, minPairs=4`.
- These are model-based error rates, not measurements of real engine outcomes.
  Real colour-reversed pairs may have a different variance/correlation; this
  simulation checks the implementation and sample-size magnitude, not a
  universal false-positive guarantee.

## Results (share of simulated trials)

At true 0 Elo (null):

| max pairs | trials | accept-h0 | accept-h1 | unresolved |
|---:|---:|---:|---:|---:|
| 50 | 10,000 | 0.000 | 0.000 | 1.000 |
| 128 | 10,000 | 0.000 | 0.000 | 1.000 |
| 512 | 5,000 | 0.000 | 0.000 | 1.000 |
| 2,000 | 3,000 | 0.0767 | 0.0053 | 0.9180 |

At true +5 Elo:

| max pairs | trials | accept-h0 | accept-h1 | unresolved |
|---:|---:|---:|---:|---:|
| 128 | 5,000 | 0.000 | 0.000 | 1.000 |
| 512 | 5,000 | 0.000 | 0.000 | 1.000 |
| 2,000 | 3,000 | 0.0020 | 0.0850 | 0.9130 |
| 4,000 | 1,000 | 0.028 | 0.327 | 0.645 |
| 8,000 | 1,000 | 0.039 | 0.718 | 0.243 |

At true +20 Elo:

| max pairs | trials | accept-h0 | accept-h1 | unresolved |
|---:|---:|---:|---:|---:|
| 128 | 5,000 | 0.000 | 0.000 | 1.000 |
| 512 | 5,000 | 0.000 | 0.0234 | 0.9766 |
| 2,000 | 3,000 | 0.000 | 0.9930 | 0.0070 |

## Findings

1. **The 0→5 Elo SPRT is essentially unresolved at the 50–512 pair budgets
   used by the previous screens.** Even a true +5 Elo candidate was accepted
   zero times out of 5,000 at 512 pairs in this model. “Continue” after such a
   budget is therefore not evidence of no effect.
2. **A +5 Elo effect needs thousands of pairs** for useful power. At 2,000
   pairs the model accepted only 8.5% of true +5 Elo alternatives; at 8,000 it
   was 71.8%. The approximate normal drift predicts roughly 7,000 pairs to
   move from one boundary to the other at 5% error rates.
3. **Null false-accept rate was low at 2,000 pairs (0.5% h1)** in this model,
   but acceptance of h0 was only 7.7% because power is still low. The test is
   conservative/slow at this boundary, not fast.
4. **Large-effect screening works: +20 Elo resolved in ~99% of trials at
   2,000 pairs** and occasionally by 512. Smaller elo1 targets reduce power
   further; larger elo1 targets (e.g. 0→20) would resolve faster and are more
   appropriate for early screening.
5. The previous small-sample positive leads collapsing at 64–128 pairs are
   consistent with these power limits. No prior result needs to be upgraded;
   descriptive Elo intervals remain the correct interpretation.

## Consequences for the research protocol

- Pre-register `elo0`, `elo1`, alpha, beta, `minPairs`, `maxPairs`, openings
  and seed. Do not begin adoption procedures on a `continue` at a low budget.
- Use larger elo1 (e.g. 0→20) for early screening only if the candidate's
  expected effect could be that large; otherwise budget thousands of pairs.
- Report `continue` as **unresolved**, not “no improvement”.
- Independent confirmation should use a pre-specified fresh seed/opening set
  and should not treat an exploratory look as a stopping decision.
- Validate these simulation conclusions with actual paired outcomes and, later,
  account for multiple testing/selection among many candidates.

## Next action (M-SR1)

Write a compact pre-registered campaign template and add the calibration script/
tests to CI. Then select a candidate with effect size/power justified by this
audit before spending further match compute.
