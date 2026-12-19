# Controlled old versus new match protocol

This is a design, not a match result. The M6 calibrator is offline. An
unchanged playing policy cannot gain Elo from an offline study. Require a
separately reviewed, reversible candidate that actually changes decisions
before spending the match budget. Test in an authorised offline harness.

## Register before playing

- Pin old and new commits, compiler, flags, binary and network SHA-256,
  options, CPU affinity, OS, opening file and order seed, controller and
  ruleset. Use the same build except for the treatment for causal attribution.
  A historical release comparison measures the entire bundle of changes.
- For the direct test fix one physical machine, one thread per engine,
  64 MiB hash each, ponder off, no tablebases, one game at a time, 10 s
  plus 0.1 s per move per side. Use a tournament clock controller with
  measured wall times, UCI clocks, legal replay and recorded PGNs. The
  present fixed-movetime runner alone cannot implement this clock.
- Pilot 50 disjoint opening families for plumbing and variance only.
  Before the primary test choose one balanced, externally sourced position
  per independent held-out family, excluded from development and pilot.
  Remove transpositions before freezing. Randomise family order and first
  colour using recorded seed 1927. Play each opening twice, reversing colours.
  Restart engines and restore identical read-only prior snapshots before
  every game. No cross-game updates, shared caches or online learning.
- Primary target is a +10 Elo effect with 80% nominal power. Let s be the
  pilot standard deviation of the two-game mean score. Freeze N before
  play as max(1000, ceil((2.802 * s / (1/(1+10^(-10/400)) - 0.5))^2)).
  This is a normal-approximation planning estimate. If resources are
  insufficient, report a pilot only. No interim success stopping or tuning.
- Replay all moves independently. Use mate, stalemate, insufficient
  material, claimable repetition and fifty-move draws. No evaluation or
  ply-limit draws. Treat engine timeouts, illegal moves and crashes as losses
  and block promotion on reliability failure. Preserve controller failures,
  suspend and rerun both games of an affected pair after repair under the
  same schedule. Missing pairs invalidate the primary analysis.

## Analysis

Report W/D/L, failures, time usage, nodes, peak memory and the five counts
for new-engine pair scores 0, 0.5, 1, 1.5, 2. Compute p as mean pair score
divided by two. Transform p to 400 log10(p/(1-p)) Elo. Resample N whole
pairs with replacement 10,000 times (seed 1927), transform the 2.5% and
97.5% score quantiles and report infinite endpoints honestly. A degenerate
bootstrap is inconclusive. Require a positive lower bound and all reliability
gates for a strength claim. Never run a second stopping rule on these games.

For opponent-specific benefit run the separate three-arm M16_GATE.md
experiment against the same pinned Stockfish version and resources. Compare
within-family score differences against both controls. Keep a separate
30 ms replication if desired. The historical 0 W, 31 L, 23 D against
Stockfish is a different comparison and supplies no old-versus-new delta.

## Completed time-allocation pilot

[Registered run, results and replay commands](clock_pilot/README.md).
The 0.032 cap scored 48.5% against 0.025 in 100 games. Keep the default.
