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
  helpers (currently helpers only, not wired to UCI mode selection) —
  implemented in the Tournament compliance profile section below.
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

- The detector guard was depth < 3, but the time manager only calls it from
  rootDepth 4, so the earliest possible boost was depth 4.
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
- Note added after the seed-421 run: this screen predates the cross-search
  evaluation-perspective fix described below. It is exploratory evidence about
  the uncorrected policy, not about the corrected policy.

## Pre-registered confirmation: Boost vs Normal (seed 421)

This section was committed before any seed-421 games were played.

**Status: STOPPED at 76 pairs, not used for an efficacy decision.** While the
run was in progress, code inspection found that Xenon's live evaluation
history persisted across moves while root scores are side-to-move relative.
The first detector call of each new search could therefore compare the new
side's score with the opponent's evaluation from the previous move and report
roughly double the evaluation as a "swing". The run was cancelled immediately
(partial counts `[0,9,52,15,0]`, LLR +0.437 -> continue, archived as
`tritium_xenon_confirm_seed421_stopped.json`). Seed 421 is not reused for the
corrected policy.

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

## Cross-search evaluation-perspective defect and fix

- `Search::Thread::startSearch()` calls the detector only inside the time
  manager at `rootDepth >= 4`. `Xenon::liveLastEval` was reset only by
  `Xenon::newGame()` (UCI `ucinewgame`), not at the start of a search.
- Root scores are reported from the side-to-move perspective. After a move the
  side to move flips, so the first detector call of the new search compared
  the new side's depth-4 score with the previous mover's evaluation. A normal
  +/-40 cp evaluation would look like an 80 cp swing and trigger Boost at
  depth 4 even in a stable position. This affected both earlier screens.
- Fix: added `Xenon::newSearch()`, which clears the live evaluation history and
  swing; `Xenon::newGame()` now calls it, and the main search thread calls it
  once at the start of every search. The detector depth guard is now 4 to match
  its actual call site.
- Corrected effective policy: at root depth 4, boost only when the position is
  close (|score| <= 60 cp) and the best move just changed (stability <= 1).
  From depth 5 onward, boost when either the within-search evaluation swing is
  >= 70 cp or the close-and-recently-unstable condition holds. Boost still
  multiplies the optimum-time threshold by 1.5 (Boost) or 2.0 (Maximum), always
  bounded by maxTime.
- The core self-test now checks that a new search ignores the previous side's
  evaluation while a genuine swing inside one search still triggers. The
  seed-409 screen and the stopped seed-421 run must not be cited as evidence
  for this corrected policy; fresh seeding is required.

## Exploratory corrected-policy screen (seed 433)

Note: this screen predates the centipawn-unit correction below. Its threshold
comparisons used raw engine units (about 25/29 UCI cp), not the documented
70/60 cp policy. It is exploratory evidence only about that earlier version.

After the cross-search reset (commit `5c5812b`, rebuilt `Tritium.exe` sha256
`d1f72b7f...`), 128 fixed pairs, seed 433, 500 ms + 5 ms, max 120 plies,
clock_pilot openings, `Xenon Mode=Boost` vs Normal with the same binary:

- Counts `[0,17,99,11,1]`, score 0.4921875, descriptive Elo -5.43,
  paired-bootstrap 95% interval -20.38 to +9.50, SPRT LLR -0.655 -> continue;
  no time-loss games. Total elapsed 210.7 s across 256 games (mean 823.0 ms).
- Same-schedule diagnostic baseline: `Xenon Mode=Normal` on both arms, seed
  433, same 128 pairs. Counts `[0,16,99,12,1]`, Elo -2.71 (same-engine
  asymmetry/noise, not an opponent result), LLR -0.430, no time losses, total
  elapsed 212.9 s (mean 831.5 ms).
- The Boost arm therefore used essentially the same total time as Normal at
  this sample size (-1.0%); no efficiency gain or extra-time burden is
  detected. The playing-strength point estimate is slightly negative and the
  interval spans zero.
- This is an exploratory screen, not confirmation. The corrected policy does
  not show a plausible positive signal, so the long pre-registered
  confirmation was not launched. The seed-421 pre-registration is superseded
  and must not be resumed. Normal remains the default; Boost and Maximum remain
  experimental. Further work needs trigger/time telemetry and a redesigned
  allocation policy before spending more match compute.

## Tournament compliance profile (default Off)

The existing `Xenon::Compliance` helpers are now enforced at the UCI boundary.
All new options default to off/unrestricted so ordinary play and the
pre-registered match above are unchanged.

| Option | Type | Default | Purpose |
| --- | --- | --- | --- |
| `Xenon Compliance` | combo `Off` / `Tournament` | `Off` | Enables the organizer profile |
| `Xenon Max Threads` | spin 1..1024 | 1 | Thread cap while the profile is active |
| `Xenon Max Hash` | spin 1..33554432 | 64 | Hash cap (MB) while the profile is active |
| `Xenon Allow Boost` | check | `false` | Whether Boost may be selected |
| `Xenon Allow Maximum` | check | `false` | Whether Maximum may be selected |

When `Xenon Compliance=Tournament`:

- Selecting Boost or Maximum without the matching allow option is refused; the
  effective mode is reset to Normal and the engine logs
  `info string Xenon compliance: mode <mode> not permitted; using Normal`.
  Selecting an allowed non-Normal mode logs `mode <mode> permitted`.
- Threads and Hash are clamped to the profile caps when the profile is enabled
  and on later `setoption` calls. The UCI option's current value is updated to
  the effective value and the clamp is logged. Lowering a cap never restores a
  previously higher request automatically.
- Enabling the profile, or changing any profile limit while it is active,
  logs the active manifest:
  `info string Xenon compliance Tournament: threads<=N hash<=NMB boost=yes|no maximum=yes|no`.
  Disabling it logs `info string Xenon compliance Off`.
- `Xenon::boostAuthorized()` also checks `permitted()` as defense in depth, so
  a search cannot boost under an active profile that disallows the mode.

The default profile values are 1 thread, 64 MB, no Boost and no Maximum (the
defaults of `Xenon::Compliance`). Scope limit: this iteration enforces only
mode permissions and Thread/Hash caps. It does not yet control tablebases,
opening books, pondering, opponent persistence, learning, or external
communication; those require separate enforcement before the profile can be
described as complete tournament compliance.

Tests: `tests/xenon_core_selftest.cpp` covers authorization under an active
profile, and `tests/xenon_compliance.test.mjs` covers the UCI default-off
behavior, the ordered refusal/clamp audit messages and re-enabling a mode.

## Centipawn-unit correction (2026-12-30)

The engine's internal root `Score` uses 240 units per pawn; UCI centipawns are
`100 * score / 240`. The v2 trigger compared raw engine units against 70 and
60, so the documented thresholds were actually about 29 and 25 UCI cp. The
detector now converts magnitudes with `Xenon::toCpMagnitude()` before comparing:

- an evaluation swing >= 70 UCI cp (168 raw units) triggers;
- |score| <= 60 UCI cp and stability <= 1 triggers.

Self-tests cover the 69/70 cp swing boundary and the 60/61 cp close boundary.
All screens before this correction (seeds 401, 409, the stopped 421 partial,
and 433) used the raw-unit comparison and must not be cited as tests of the
documented 70/60 cp policy. Normal remains the default; its bench tree is
unchanged (3,629,540 nodes).

## Decision trace and boost audit

`Xenon Trace` (check option, default `false`) emits one line per time-manager
decision at root depth 4+ while a non-Normal mode is authorized and a clock
time limit is active:

`info string xenon decision depth=7 score_cp=42 stability=0 swing_cp=70 boost=1 reason=swing elapsed_ms=6 base_ms=10.25 threshold_ms=15.38 max_ms=390 mode=Boost`

- `elapsed_ms` is the measured budget time; `base_ms` is the unboosted
  threshold; `threshold_ms` is the threshold after the Xenon multiplier;
  `max_ms` is the hard cap. When `boost=0`, the two thresholds are equal.
- `score_cp` and `swing_cp` are UCI centipawns. `reason` is `swing`, `close` or
  `none`.
- Trace is off by default and does not change search decisions. When enabled it
  adds stdout lines per completed depth, so use it for diagnostics, not timed
  matches.

`tools/xenon_boost_audit.mjs` plays self-play with the trace enabled and counts:

- redundant boost: `elapsed_ms <= base_ms`, so the search would continue anyway;
- effective boost: `base_ms < elapsed_ms <= threshold_ms`, so the boost prevents
  a stop at that depth;
- overrun boost: `elapsed_ms > threshold_ms`, so the search stops despite the
  boost.

It also records effective boosts followed by another completed depth. This is a
diagnostic, not a strength test.

### Audit: seed 433, 10 pairs (20 self-play games), 500+5 ms, max 120 plies

- 1,952 searches (all reached depth 4), 12,400 decisions, 1,598 boosts:
  1,426 from the close signal and 172 from the swing signal.
- 1,115 redundant (69.8%), 204 effective (12.8%), 279 overrun (17.5%).
- 656 searches (33.6%) had at least one boost; 186 (9.5%) had at least one
  effective boost. All 204 effective boosts were followed by another completed
  depth.
- Effective boosts by depth: depth 5: 1; 6: 9; 7: 49; 8: 68; 9: 54; 10: 21;
  11: 2. No boost occurred beyond depth 13. The 1,332 decisions at depths
  above 24 were ordinary deep-search iterations, not boosts.
- Reading: early close/unstable signals are usually redundant; the boost only
  changes the stop decision when a signal is still present as the unboosted
  threshold is crossed, which happened in about one in ten searches.

## Exploratory unit-corrected screen (seed 439)

128 fixed pairs with the rebuilt binary (sha256 `e44c35e9...`), seed 439,
500 ms + 5 ms, max 120 plies, clock_pilot openings, `Xenon Mode=Boost` vs
Normal:

- Counts `[0,19,90,18,1]`, score 0.501953125, descriptive Elo +1.36,
  paired-bootstrap 95% interval -14.94 to +19.02, SPRT LLR -0.074 -> continue;
  no time-loss games. Total elapsed 214.5 s across 256 games.
- Exploratory only; the interval spans zero and no gain is claimed. This is the
  first strength screen of the centipawn-corrected policy.
- The audit explains why a large effect is unlikely: only about 13% of boost
  decisions change the stop decision, and about 9.5% of searches receive a
  decision-changing boost. A future gain must be validated with a larger
  pre-registered sample; the policy should be redesigned to act at the actual
  stop decision rather than relying mostly on redundant early boosts.

## Next policy direction

- Use the trace/audit to design a stop-proximity-aware burst: carry a critical
  signal into the stop decision, or budget at least one extra iteration on
  critical positions, under a per-move or per-game extra-time cap.
- Keep Normal as the default and require a pre-registered match with a positive
  result before changing it.

## Extended boost audit and Maximum comparison (2026-12-30)

The audit tool now reports outcomes per trigger reason and estimates whether a
short criticality memory would change later stop decisions. Self-play traces
vary between reruns because wall-clock time management changes trajectories;
the figures below are diagnostic magnitudes, not fixed constants.

Boost sample (10 pairs, seed 433, 500+5 ms, max 120 plies):

- 2,257 searches, 12,354 decisions, 1,522 boosts.
- 1,020 redundant (67.0%), 201 effective (13.2%), 301 overrun (19.8%).
- Close reason: 1,311 boosts (881 redundant, 173 effective, 257 overrun).
  Swing reason: 211 boosts (139 redundant, 28 effective, 44 overrun).
- Of 1,943 unboosted threshold stops, a 4-depth criticality memory would let
  115 continue under the 1.5x threshold while 223 would still stop; an 8-depth
  memory gives 119 / 225. In total 2,244 searches stopped at the time threshold;
  13 ended otherwise.
- This confirms the main limiter: early signals are mostly redundant and by the
  stop decision the signal is often absent.

Maximum sample (same self-play setup, mode Maximum, 2x threshold):

- 2,063 searches, 11,590 decisions, 1,571 boosts; 1,018 redundant (64.8%),
  298 effective (19.0%), 255 overrun (16.2%).
- 258 searches (12.5%) had at least one effective boost versus 190/2,257
  (8.4%) in the Boost sample. The runs followed different trajectories; this
  is a descriptive comparison of mechanism activity, not a strength result.
- Maximum converts more boosts into useful extensions, but about 65% of boosts
  are still redundant.

## Fresh validation openings and campaign analysis

The clock_pilot README states that its 50 openings were selected using the old
engine, may favour old, do not guarantee statistical independence, and should
be retired from confirmatory use. All Xenon strength screens so far used that
pilot book and are therefore exploratory.

- New book: `BENCHMARKS/xenon_validation_2026-12-30/openings.json`, 1,000 unique
  roots from 106 families, SHA-256
  `34205bbfb7d0b128933472a135b466fc285fb41b17d37915ff0882959dd6539b`.
  Source: pinned CC0 Lichess chess-openings commit
  `48a8c0e733facfdc9a3723fe882e51ec28014074`; salt
  `2026-12-30-xenon-validation-v1`; pilot roots excluded. Public release
  `Tritium-0.1.89.exe` (depth 8, |cp| <= 45) was used as an independent
  balance judge: 1,718 evaluated, 718 rejected, 1,000 selected. Details are in
  that folder's README and `metadata.json`.
- Derivation tool: `tools/xenon_validation_openings.mjs`.
- Campaign analysis: `tools/xenon_campaign_analysis.mjs` validates fixed-sample
  search_sprt shards (seed distinctness, consistent pins, opening schedule,
  fixed sample, time losses), pools their pairs, and reports the standard
  paired bootstrap plus an opening-cluster bootstrap with the same deterministic
  RNG seed (1927). Tests cover the book and synthetic shards.
- Validation rules: per `docs/SPRT_CALIBRATION_AUDIT_2026-12-28.md`, a 0 -> 5
  Elo SPRT at 50-512 pairs is essentially unresolved. Earlier Xenon "continue"
  results are unresolved for realistic effects, not evidence of no effect.
- The pre-registered confirmatory test is
  `docs/SC-20261230-03-Xenon-Maximum-superiority.md`: fresh book, 8,000 fixed
  pairs (8 seeds x 1,000), pooled paired-bootstrap lower 95% > 0 plus
  opening-cluster lower 95% > 0, zero time losses, and no early stopping.

## Confirmatory Maximum result (SC-20261230-03, 2026-12-30)

The pre-registered fixed-sample confirmation completed. The run was interrupted
by the execution environment and resumed from each shard's checkpoint with the
same pin and seed; all eight shards reached exactly 1,000 pairs. No result-based
stopping, added pairs or design changes occurred.

- 8,000 pairs (16,000 games), fresh book, `Xenon Mode=Maximum` vs Normal, same
  frozen binary SHA-256
  `94ae2ab140091d53952e3e29001b4c2cb8e362adc6111036f332aa219994a2ca`.
- Counts `[98, 1416, 5281, 1140, 65]`, score 0.4893125, descriptive Elo -7.43;
  pooled paired-bootstrap 95% interval **-9.86 to -4.97**, opening-cluster
  bootstrap 95% interval **-9.95 to -4.84**; SPRT LLR -32.95 -> accept-h0
  (diagnostic only). Zero time-loss games. Sum of game elapsed times 13,974.7 s.
- All pair count, opening count, pin, seed, same-binary, fixed-sample, equal
  cluster and time-loss gates passed. The two positive lower-bound gates failed
  because both intervals are negative.
- **Outcome: rejected.** Maximum shows a strength regression of about 7 Elo in
  this configuration, not a gain. Normal remains the default; do not promote
  Maximum on this evidence.
- The pre-registered fresh 2026-12-30 opening book has now been used for
  confirmation and must not be reused as an unseen validation set. Raw records
  and the analysis report are archived in
  `BENCHMARKS/xenon_campaign_20261230_maximum/`.

The current adaptive threshold heuristic is therefore rejected for promotion.
Any future Xenon controller needs a new mechanism and a new pre-registered
test on fresh data. The earlier Boost screens remain exploratory and
unresolved; none of this establishes a gain.

### Post-hoc clock-use diagnostic (not pre-registered)

`tools/xenon_campaign_time_audit.mjs` reconstructs each engine's charged clock
from the archived `remainingMs`, timed move counts, the 500 ms base and +5 ms
increment. There were no time-loss games. Report:
`BENCHMARKS/xenon_campaign_20261230_maximum/time_usage_posthoc.json`.

- Normal used 6,570,799 ms and Maximum used 6,755,674 ms in total: +184,875 ms,
  or +11.55 ms per game (+2.8%); the mean pair difference was +23.11 ms
  (descriptive 95% interval 22.28 to 23.94 ms). Maximum used more time in
  5,841 of 8,000 pairs; timed move counts were almost identical (850,665 vs
  850,544).
- Extra relative time was associated with worse results. Quartiles of pair time
  difference (Maximum minus Normal) gave mean pair points of 1.1455, 1.01875,
  0.93275 and 0.8175 from least to most extra time (1 point is even). Maximum
  used a mean 368.17 ms in games it won (Normal 385.30 ms), 432.85 ms in draws
  (Normal 420.92 ms) and 391.92 ms in games it lost (Normal 359.67 ms).
- This is descriptive and cannot alone prove that extra time caused the losses
  (hard positions can trigger both time spending and bad results). It is
  consistent with the randomized negative result and argues against simply
  increasing the boost multiplier again. A future mechanism should be
  budget-aware (for example time-neutral reallocation or an explicit reserve)
  and be validated on new fresh data.
