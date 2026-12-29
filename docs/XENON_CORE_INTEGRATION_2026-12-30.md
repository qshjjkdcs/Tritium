# Xenon core integration — 2026-12-30

Baseline: `origin/develop` `a745573`.

## Outcome

Xenon is no longer a plugin or sub-engine. The adaptive computational-boost
controller is an internal part of the main Tritium engine, configured by the
existing UCI option `Xenon Mode` (Normal / Boost / Maximum). The name Xenon is
retained internally and in that UCI option.

## Changes

- `src/xenon.h`: removed the Windows subsystem/attachment dependency from
  `boostAuthorized()`. An explicit non-Normal UCI mode is now the sole
  authorization and works on all platforms. Normal mode remains a no-op.
- `src/subsystems.h`: removed the `xenon` catalog entry, so it has no separate
  plugin home/picker entry.
- `src/main.cpp`: removed the `Xenon.exe` executable-name fallback.
- `src/subsystem_checks.cpp`: removed the Xenon subsystem diagnostic.
- Tests that used Xenon as an arbitrary attached-plugin fixture now use
  `boron`/`argon` (connections) and `helium` (home-face rendering). The offline
  subsystem-home browser expectations no longer include Xenon.
- Added `tests/xenon_core_selftest.cpp` covering mode parsing, authorization
  without attachment, invalid mode rejection and compliance clamps.
- Fixed the criticality detector's evaluation-swing calculation: it compared
  changes in `abs(score)` and therefore missed a +100 -> -100 reversal. It now
  tracks signed evaluation deltas with an explicit first-observation flag.
  Added a self-test for that reversal.

## Release and compatibility policy

- Historical `Xenon-<version>.exe` and `Xenon.exe` assets remain historical
  release artifacts only. **No future release should create Xenon-versioned or
  separate Xenon executables.** Future Tritium builds contain the controller.
- The `Xenon Mode` UCI option remains for compatibility. Default is still
  `Normal`.
- This change does not claim a strength gain. The earlier burst pilot was
  negative (Boost Elo -13.9, 95% CI -27.9 to -3.5) for the old
  attachment-gated mechanism and remains historical evidence. The new core
  path still needs its own corrected, pre-registered validation.

## Verification

- `mingw32-make -j4 nopgo build=avx2`: pass.
- `mingw32-make test build=avx2`: pass.
- UCI conformance: 23/23; core gate: pass (110 positions).
- Xenon mode settings tests: 3/3 pass; Xenon game replay: 7/7 pass.
- Cross-folder plugin connection test: compile and run pass (using boron/argon).
- Xenon core self-test: compile and run pass.
- Xenon core self-test after the signed-swing fix: pass.
- Offline subsystem-home browser test expectations updated; not run locally
  because the Playwright/Edge dependency was not installed in this worktree.

## Remaining work

- Rebuild the Xenon controller from the prompt's adaptive/boost priorities
  without assuming the old burst gate behaviour.
- Add explicit tournament compliance enforcement using the existing Compliance
  helpers (currently helpers only, not wired to UCI mode selection).
- Validate any non-Normal default change with a pre-registered matched-game test.
- Remove/update residual historical Xenon docs and unused GUI identity strings
  only in a separate reviewed cleanup; no visual redesign is part of this patch.

## Exploratory core Boost screen (2026-12-30)

After integrating the core path and fixing signed evaluation swings, a
mixed-clock screen compared `Xenon Mode=Boost` against Normal with the same
`Tritium.exe` (branch head `46e0842`, rebuilt), 128 fixed pairs, seed 401,
500 ms + 5 ms, max 120 plies, standard clock_pilot openings.

- Counts `[1,15,105,7,0]`, score 0.48046875, descriptive Elo -13.58,
  paired-bootstrap 95% interval -27.20 to 0.00, SPRT LLR -1.665 -> continue;
  no time-loss games.
- This was a small exploratory screen, not a pre-registered confirmation test.
  It is directionally negative and consistent with the older negative burst
  pilot. Do **not** promote Boost; Normal remains the default.
- Do not increase sample size blindly to chase a positive result. The next work
  should redesign the criticality/boost policy or validate a new pre-registered
  hypothesis instead.

## Criticality policy v2 (commit `5592746`)

The first core screen showed the old trigger was too eager: `stability <= 1`
is true at the start of almost every search (depth 1), so Boost was effectively
active on ordinary moves rather than only critical moments. v2 keeps the signed
evaluation state but changes the decision:

- No boost before root depth 3.
- At depth >= 3, boost when either the signed evaluation swing since the
  previous iteration is >= 70 cp, or the position is close (|score| <= 60 cp)
  and the best move changed at the last iteration (stability <= 1).
- Removed the unconditional `stability <= 1` trigger. Instability alone is no
  longer enough.
- Boost still multiplies the optimum-time threshold by 1.5 (Boost) or 2.0
  (Maximum), bounded by `maxTime`.

### Exploratory v2 Boost screen (2026-12-30, seed 409)

- Same rebuilt `Tritium.exe` (sha256 `971e5be3...`), `Xenon Mode=Boost` vs
  Normal, 128 fixed pairs, seed 409, 500 ms + 5 ms, max 120 plies,
  clock_pilot openings.
- Counts `[0,18,91,17,2]`, score 0.505859375, descriptive Elo +4.07,
  paired-bootstrap 95% interval -13.58 to +21.74, SPRT LLR +0.097 ->
  continue; no time-loss games.
- Efficiency readout: 209.5 s elapsed across 256 games, mean 818.3 ms/game
  (median 885 ms); terminations: 140 ply-limit, 66 repetition, 41 checkmate,
  8 material, 1 stalemate. The runner records game elapsed time, not node
  counts, and both arms play in each game, so this is a descriptive whole-match
  cost, not a per-arm attribution.
- Exploratory only: the interval spans zero and no gain is claimed. Normal
  remains the default.

## Pre-registered confirmation: Boost vs Normal (seed 421)

This section was committed before any seed-421 games were played.

- Frozen candidate: v2 policy at commit `5592746`; binary `Tritium.exe`
  sha256 `971e5be3f5d64de36fd75273cd2dcdbeba4942b900f9af738119f8e1260fb08a`,
  copied to a separate stable path for the run.
- Arms: baseline = same binary with default `Xenon Mode=Normal`; candidate =
  same binary with `Xenon Mode=Boost`. All other options identical.
- Protocol: `tools/search_sprt.mjs`, `BENCHMARKS/clock_pilot/openings.json`,
  500 ms + 5 ms, max 120 plies, seed 421, min-pairs 128, max-pairs 2000,
  Threads 1, Hash 64, MultiPV 1, HumanLike false, Contempt 0, ModularEval
  false, Move Overhead 10.
- SPRT: elo0 = 0, elo1 = 5, alpha = beta = 0.05, pseudocount = 0.1. The tool
  stops at LLR >= +2.944 (accept H1) or LLR <= -2.944 (accept H0) once at
  least 128 pairs are complete, or at 2000 pairs.
- Interpretation fixed in advance: accept-H1 is evidence for a playing-strength
  gain of roughly 5 Elo for this exact configuration (a screening-test result,
  not a release gate on its own); accept-H0 means the test did not establish a
  gain, so Boost is not promoted; reaching 2000 pairs without a decision is
  inconclusive and Normal stays the default. No extension beyond 2000 pairs
  without a new pre-registration and fresh seed.
- The test has limited power for effects between 0 and 5 Elo by 2000 pairs; an
  inconclusive result is not evidence of no effect.
- Secondary efficiency readout (descriptive): total and mean `elapsedMs`,
  termination-reason mix and time-loss count. No per-arm node telemetry exists
  in this runner.
