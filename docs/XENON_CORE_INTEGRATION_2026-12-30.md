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
