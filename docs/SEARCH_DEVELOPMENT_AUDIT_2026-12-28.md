# Search development audit and prioritised plan — 2026-12-28

Mission: improve playing strength per unit of computation, starting from the
existing Obsidian-derived alpha-beta search and NNUE evaluation. Do not replace
working architecture or add speculative features without statistical evidence.

## What exists

- Core search in `src/search.cpp`: iterative deepening, aspiration windows, PVS,
  transposition table, move ordering (history, capture/continuation history,
  killers, counter-moves, SEE), null-move pruning, LMR, late-move pruning,
  futility/reverse-futility/razoring, ProbCut, singular extensions and
  quiescence search.
- NNUE incremental evaluation, correction history, score adjustments, thread
  state and Syzygy hooks are already integrated.
- Correctness/performance gates: `make test`, `tools/core_gate.mjs`,
  `tools/differential_perft.mjs`, `tools/uci_conformance.mjs`,
  `tools/timing_stress.mjs`, `tools/fuzz_uci.mjs`, sanitizer CI.
- Match tools: `tools/uci_match.mjs` (movetime, paired openings, WDL/Elo),
  `tools/match_rules.mjs` (legal replay), `tools/paired_clock.mjs` /
  `tools/paired_score.mjs` (paired-clock campaign + paired bootstrap),
  `tools/engine_gate.mjs` (fixed-sample three-arm gate) and
  `tools/bench_stats.mjs` (Elo, trinomial SPRT).
- Tuning: compile-time `DO_TUNING` in `src/tuning.h`, UCI `tune` SPSA export,
  and parameter bounds in `src/search.cpp`. There is no automated tuning driver
  and tuning is off in normal builds.
- Fusion: self-play/training/validation workers exist. Current local evidence
  shows 93 cycles / 5,194 games with no promotion, so training infrastructure
  is not yet the first blocker for search research.

## Gaps found

1. There was no paired-game sequential test for search candidates. The existing
   `uci_match` CLI always runs a fixed game count and prints descriptive Elo.
2. No persistent search-experiment record captured engine hashes, options,
   opening set, pair outcomes and stopping decision together.
3. Search defaults have not been validated by statistically meaningful matches.
   Bench node count and NPS are diagnostics, not strength evidence.
4. The SPSA export exists, but a normal build cannot accept runtime parameter
   overrides, so tuning is not yet reproducible through the normal UCI binary.
5. No search-evolution candidate database or isolated candidate evaluation
   workflow exists. Do not build that until matches/repeatability are reliable.
6. NNUE and Fusion work is larger in scope than needed for the first search
   experiments. Keep it parallel and compatible, but do not let it delay
   conventional search gains.

## Priority plan

### Immediate: statistical match layer (this change)

- Add pentanomial pair summaries plus generalized paired SPRT to
  `tools/bench_stats.mjs` (Van den Bergh / Fishtest-style mean/variance
  approximation, small prior to keep tiny samples finite).
- Add `tools/search_sprt.mjs`: baseline vs candidate, colour-reversed opening
  pairs, fixed Threads/Hash/MultiPV/overhead, engine/eval SHA-256 pins,
  checkpoint/resume, and a complete experiment JSON record. Paired bootstrap CI
  included when at least two pairs exist.
- Keep acceptance decisions as **screening only**; a default change still needs
  tactical correctness, timing/UCI gates and independent long-control matches.

### Next: reproducible baseline and first conventional experiments

1. Record v0.1.89-vs-itself and candidate baselines with `search_sprt.mjs`
   (short movetime first, then longer paired clocks).
2. Use short paired SPRT screens for targeted, low-risk search changes, then
   retest accepted candidates with independent openings, longer controls, and
   possibly more threads. Do not tune on one opening set only.
3. Candidate areas in order of expected value/risk:
   - move ordering/history interactions and aspiration/LMR parameters;
   - verification of pruning margins on tactical suites before accepting;
   - evaluation/correction-history integration only after search screening.
4. Build a searchable experiment database only from the runner's JSON records.
   Every record should carry parent, hypothesis, source/version pins, config,
   outcome, confidence interval, cost and decision.

### Then: automated tuning and evolution

- Add a normal-build runtime parameter override for only the whitelisted,
  bounded search parameters, behind an explicit tuning build/flag.
- Implement SPSA (bounded, deterministic seeds, independent holdout validation)
  before any more complex optimizer.
- Add mutation/recombination lineage tracking and isolated candidate branches
  after SPRT screening is trustworthy.

### Separately / later

- Continue NNUE/training work where it does not conflict with the above.
- Explore MCTS/hybrid search only after alpha-beta baseline and evaluation
  harness are solid and have a stable rollback path.

## Compatibility constraints

- Preserve existing UCI options and Fusion worker expectations; keep `develop`
  compatible with the v0.1.89 engine and validators.
- Version only programs that actually changed. A Fusion-only change must not
  produce a new Tritium tag/release.
- Every change must run the existing correctness gates plus any new focused
  tests.

## Implemented in this change

- `tools/bench_stats.mjs`: `expectedScore`, `pentanomial`, `sprtPentanomial`.
- `tools/search_sprt.mjs`: checkpointable paired SPRT runner (new).
- `tools/uci_match.mjs`: export existing `playGame` for reuse; no behaviour change.
- `tests/search_stats.test.mjs`: pentanomial/SPRT unit tests.
- CI match-rules job runs the new statistics test.

### Tuning build follow-up (round 1)

- `make tuning build=avx2` now produces a separate `Tritium-tuning` executable.
  It compiles with `-DDO_TUNING` directly from sources, so normal `.o` files and
  the release `Tritium.exe` are not polluted.
- Fixed two tuning-only template errors in `src/search.cpp` (explicit int
  conversions for `std::clamp` and `std::max`).
- Fixed `src/tuning.cpp` to report each parameter's real `min`/`max` in UCI
  option lines instead of hard-coded placeholder bounds.
- Verified: tuning UCI lists mutable parameters, `setoption name LmrBase value
  120` changes its reported value, and `tune` emits SPSA input rows. A normal
  UCI build still lists no tuning parameters, passes 23/23 UCI checks and retains
  the same bench node count. Tuning build also passes 23/23 UCI checks; full
  native tests pass.

### First real screening match (round 2)

- `search_sprt.mjs` now accepts repeated `--option-a NAME=VALUE` /
  `--option-b NAME=VALUE` overrides and includes them in the experiment pin.
- Screening run: `Tritium-tuning.exe` default vs the same binary with candidate
  `LmrBase=100` (default 94), `movetime=30`, 4 colour-reversed pairs from
  `BENCHMARKS/clock_pilot/openings.json`, seed 17, Threads 1, Hash 64.
- Pair scores for the candidate were `[0.5, 1.5, 0.5, 0.5]`, counts
  `[0,0,3,1,0]`, score 0.5625. Descriptive Elo 43.7 with paired-bootstrap 95%
  interval 0 to 137; generalized SPRT LLR +0.061 -> `continue`.
- This is inconclusive screening evidence only: **no parameter change is
  adopted and no strength claim is made**. More pairs would be required, and
  then independent validation.

### Tuning safety bounds (round 3)

- Tightened bounds for three tuning parameters used as divisors:
  `NmpEvalDiv` now `[20,347]` (was `[-53,347]`), `EarlyLmrHistoryDiv` now
  `[360,7116]` (was `[-84,7116]`), and `LmrCapHistoryDiv` now `[660,12293]`
  (was `[-907,12293]`). Defaults and normal-build code are unchanged.
- The tuning build's `tune` export now reports positive lower bounds for every
  divisor parameter, preventing division-by-zero/negative-divisor candidates
  during SPSA. Rebuilt normal and tuning executables; UCI conformance 23/23 on
  the normal build; full native tests and bench pass (3,629,540 nodes).

### Deterministic SPSA driver (round 4)

- Added `tools/spsa_search.mjs` over the tuning build. Default curated names:
  `LmrBase,LmrDiv,AspWindowStartDelta,QsFpMargin` (override with `--names`).
- Normalizes each parameter to `[-1,1]`, uses deterministic common random
  perturbations, evaluates the two perturbed candidates through paired
  `search_sprt` matches, alternates arm order, shifts the opening block per
  iteration, and checkpoints the state plus both full match records.
- This is a **proposal generator**, not an automatic default changer. The final
  candidate must still pass independent paired SPRT and full correctness gates.
- One-iteration pipeline smoke only: `LmrBase` with 1 pair per arm at movetime
  30, candidate scores 0.25 vs 0.50, gradient 1.25, proposed value 97 from
  default 94. This tiny/noisy run is **not tuning evidence**; do not adopt it.
- Added SPSA unit tests (row parsing, bounded perturbations, gradient direction)
  and wired them into CI. No release/version tag created.

### LmrBase follow-up after the safety rebuild (round 5)

- The prior 4-pair record could not be resumed against the rebuilt tuning
  executable: the engine SHA-256 pin rejected it, as designed.
- Fresh 16-pair screen on the current tuning executable: default `LmrBase=94`
  vs candidate `LmrBase=100`, movetime 30 ms, seed 17, Threads 1, Hash 64.
- Pair counts `[0,5,7,4,0]`, score 0.484375; descriptive Elo -10.9, paired
  bootstrap 95% interval -77.2 to +54.7; generalized SPRT LLR -0.057 -> continue.
- Conclusion: **inconclusive / no adoption**. The initial positive 4-pair
  impression reversed with more data, confirming why short screens must not
  become defaults.

### Check extension candidate (round 6)

- Added bounded tuning parameter `CheckExt` (`[0,3]`, default `0`) and an
  optional check extension after a move gives check when no singular extension
  is already applied. Normal builds compile with the default zero and retain
  exactly the same bench node count (3,629,540); tuning builds expose the
  parameter.
- Screening run: default `CheckExt=0` vs candidate `CheckExt=1`, 16 pairs,
  movetime 30 ms, seed 17, `clock_pilot` openings, Threads 1, Hash 64.
- Counts `[2,3,7,3,1]`; score 0.46875; descriptive Elo -21.7 (paired bootstrap
  95% interval -112.3 to +65.9); generalized SPRT LLR -0.055 -> continue.
- Conclusion: **inconclusive / no adoption**. The normal build was not changed
  functionally apart from carrying the disabled parameter. Full native tests
  and the core gate passed after the change.

### Qsearch stalemate attempt (rounds 7-8) — REVERTED

- Observed KQK FEN `8/8/8/8/8/8/2Q5/k2K4 w - - 0 1`: `c2b3` stalemates Black,
  but depth-1 MultiPV scored it `cp 32` instead of draw. The qsearch terminal
  only distinguished checkmate; a quiet frontier stalemate fell through to static
  evaluation.
- An initial fix returned draw whenever `!foundLegalMoves`, and was briefly
  committed plus a core-gate regression. **It was wrong**: `foundLegalMoves`
  only counts qsearch-generated captures/checks, not all legal moves. Ordinary
  quiet leaves (with legal quiet moves but no captures/checks) were mis-scored as
  draws. Startpos depth-3 score collapsed from cp 55 to cp 0 and bench nodes
  jumped to 3,912,077.
- The source change and its regression were reverted after this was caught.
  Startpos depth-3 cp 55 and bench **3,629,540** were restored. Full native
  tests, UCI conformance 23/23 and core gate pass.
- The 16-pair comparison against v0.1.89 was run on the broken build and is
  **invalid evidence for strength**; it is not used to judge the fix.
- Proper qsearch stalemate detection needs a full legal-move-existence check
  only when qsearch found no generated move, and requires a performance and
  strength screen before adoption. This remains an open, carefully scoped issue.

### Safe default-off QsStalemate option (round 14)

- Added bounded tuning parameter `QsStalemate` (`[0,1]`, default 0). When enabled
  and qsearch exhausted its generated moves without finding a legal move, it
  generates all pseudo-legal moves and tests legality to distinguish true
  stalemate; default builds compile the check out and are unchanged.
- Verified on the KQK position: default `c2b3` MultiPV score remains cp32;
  with `QsStalemate=1` it is **cp0**.
- 16-pair screen, `QsStalemate=1` vs default, movetime 30 ms, seed 17:
  counts `[0,5,8,3,0]`, score 0.46875, descriptive Elo -21.7 (bootstrap 95%
  interval -77.2 to +32.7), SPRT LLR -0.118 -> continue.
- **Inconclusive; option remains default off and is not adopted.** The cost of
  full legal-move checking at the horizon may offset the correctness benefit at
  short times, so any future adoption needs longer-control validation.
- Normal build: full native tests and core gate pass; UCI conformance 23/23;
  bench unchanged at 3,629,540 nodes.
- Round 19 extension to 32 pairs: counts `[0,9,16,7,0]`, score 0.484375,
  descriptive Elo -10.9, paired-bootstrap 95% interval -54.7 to +32.7,
  SPRT LLR -0.135 -> continue. Enabling `QsStalemate=1` through UCI produced
  the same benchmark node count (3,629,540); the extra full check is rarely
  reached in the bench tree. Still inconclusive and default off; a
  non-inferiority-sized sample at longer controls would be needed before
  enabling it.

### SPSA pilot and independent validation (round 15)

- Real 3-iteration SPSA pilot using `tools/spsa_search.mjs`, tuning
  `LmrBase,LmrDiv` on `Tritium-tuning.exe`, 4 pairs per arm, movetime 30 ms.
  Pilot cost about 147 s.
  - iter 1: plus 0.4375, minus 0.5000, gradient (0.3125, -0.3125)
    -> `LmrBase=95, LmrDiv=312`.
  - iter 2: plus 0.4375, minus 0.6250, gradient (1.005, -1.005)
    -> `LmrBase=97, LmrDiv=305`.
  - iter 3: plus/minus both 0.4375, gradient (0,0) -> unchanged.
- Proposed candidate `LmrBase=97, LmrDiv=305` was independently screened with
  `search_sprt.mjs` using a new seed (137), 16 pairs, movetime 30 ms, 50-opening
  clock_pilot set. Counts `[0,6,7,2,1]`, score 0.46875, descriptive Elo -21.7,
  paired-bootstrap 95% interval -88.7 to +54.7, SPRT LLR -0.081 -> continue.
- **No default change and no strength claim.** The SPSA pilot is small/noisy and
  its proposed candidate did not show a positive signal on independent openings.
  Future tuning needs more iterations/pairs or lower-noise time controls before
  any candidate can be considered for adoption.

### Searchable experiment index (round 16)

- Added `tools/search_experiments.mjs` to scan directory trees for saved SPRT
  and SPSA JSON records and emit compact, sortable summaries (engine hashes,
  options, opening set, pair counts, pentanomial score, Elo/LLR/CI, decision,
  SPSA parameters/iterations).
- Usage:
  `node tools/search_experiments.mjs scan --dir <path> [--kind sprt|spsa] [--decision ...] [--json]`.
- Added `tests/search_experiments.test.mjs` (recursive scan, filtering,
  summary fields, ignoring unrelated/corrupt JSON) and wired it into CI.
- Current records are still generated outside this repo by default; point the
  index at their directory. Tested manually against the saved SPSA pilot and
  QsStalemate screen files.

### Quiet-leaf regression guard (round 17)

- Added a core-gate depth-3 score check on the clear material-advantage FEN
  `4k3/8/8/8/8/8/8/3QK3 w - - 0 1`, requiring a cp score above 100. This guards
  the class of regression where quiet qsearch leaves were incorrectly treated
  as draws and search evaluations collapsed to cp 0.
- Current engine reports cp 589 for that position at depth 3; core gate passes
  all 110 positions. No engine default change and no release tag.

### SPRT self-calibration (round 23)

- Same-engine match: identical `Tritium.exe` as baseline and candidate, 16 pairs,
  movetime 30 ms, seed 17, opening set. Counts `[0,5,8,3,0]`, score 0.46875,
  descriptive Elo -21.7 (bootstrap 95% interval -77.2 to +32.7), LLR -0.118 ->
  continue. This is ordinary noise around equal strength, not a strength claim.
- Notably it reproduced the 16-pair QsStalemate screen distribution exactly,
  showing that candidate path was not materially differentiated at this small
  sample and that 16-pair screens have wide confidence intervals.

### Explicit insufficient-material draws (round 11)

- Added `Position::isInsufficientMaterial()`: K vs K, K vs K+B, K vs K+N and
  king-plus-bishops-only positions where every bishop is on one square color are
  dead positions. Pawns/rooks/queens, two knights, K+B vs K+N and mixed-color
  bishop positions are not marked dead.
- Search and qsearch now return `SCORE_DRAW` for these positions instead of
  relying on the NNUE happening to evaluate near zero.
- Added 10 direct selftest cases (including negative cases) to
  `tests/position_invariants.cpp`.
- Existing 120-position sample of dead positions had already returned cp0 from
  the current NNUE; this change makes the rule explicit and robust for future
  nets. After the flawed stalemate change was reverted, bench nodes are
  **3,629,540**; native tests, UCI conformance 23/23, core gate, timing stress
  and normal/tuning builds pass.
- Round 44 extended differential perft to **200/200 positions at depth 3**
  (seed 99), in addition to earlier depth-2/depth-3 samples.

## Current open backlog (as of round 26)

- **No default search-strength candidate is validated yet.** All parameter
  candidates screened so far (LmrBase 100, CheckExt=1, SPSA LMR values,
  QsStalemate=1) are inconclusive or slightly negative. Do not adopt from
  bench-node changes.
- **qsearch horizon stalemate** remains a known limitation of the default
  search. `QsStalemate=1` is a default-off, correctness-first full legal check;
  32 pairs were inconclusive. A cheaper per-node legality test and a
  longer-control non-inferiority sample are needed before enabling by default.
- **CheckExt=1** is also default-off / inconclusive; no default change.
- **Tuning needs more statistical power.** The 16-pair screens have ~±55-110
  Elo intervals; use larger pair counts, lower-noise time controls and
  independent opening seeds before adopting any parameter.
- **Next implementation candidates:** move-ordering/history interactions and
  aspiration/LMR parameter sensitivity with a higher-sample SPRT funnel; cheap
  legal-move-existence check for qsearch stalemate; then a candidate/lineage
  registry for source-level search experiments.
- The SPSA pilot and search experiment index are infrastructure only; no
  evidence they improve strength. The public release remains v0.1.89 over a
  later develop branch with the correctness and tooling commits.

### RootMove initialization and partial-MultiPV output (round 29)

- Reproduced: MultiPV 20 on Kiwipete with `go infinite` followed by immediate
  `stop` printed bogus `score mate 0` lines for not-yet-scored root moves.
  `RootMoveList::add` only initialized `move`; score and pvLength were
  uninitialized. The stop path prints every MultiPV line using those fields.
- Fix in `src/move.h`: each added root move now starts with
  `score = -SCORE_INFINITE`, `nodes = 0`, `pvLength = 0`.
- The two MultiPV print loops now skip ±SCORE_INFINITE sentinel scores, so an
  interrupted search cannot print fabricated mate lines.
- Added a core-gate regression: high-MultiPV go-infinite + stop must return no
  `score mate 0` lines. Full native tests, UCI conformance 23/23, core gate and
  bench (3,629,540 nodes) pass.

### Limit-check hot-path simplification (round 34)

- Consolidated the duplicated `Threads::mainThread()` checks in negamax and
  qsearch into one main-thread guard per node; time and node-limit conditions
  are unchanged. This is a code/hot-path simplification, not a claimed speedup.
- Full native tests, UCI conformance 23/23, core gate and both normal/tuning
  builds pass; bench nodes remain 3,629,540. NPS readings remain too noisy to
  claim a throughput change.

### Repeated benchmark runner (round 38)

- Added `tools/bench_repeat.mjs`: runs `engine bench` N times, parses the final
  `nodes nps` line, and reports median/min/max NPS and node-count consistency
  plus host metadata. Supports `--runs`, `--engine`, `--json`.
- Added parser/summary tests and wired them into CI.
- First 3-run sample on current engine: all **3,629,540 nodes**;
  NPS median 975,945 (min 787,831, max 1,006,248) — still noisy, but the runner
  makes repeated measurements explicit instead of cherry-picking one.
- Round 41 added `--compare <engine>`: runs current and comparison executables
  in alternating order and reports median NPS ratio. A 3-pair current-vs-v0.1.89
  sample gave ratio 0.9768 (current 657,168 vs 672,759 NPS) — no speed claim.

### Tuning-build CI guard (round 42)

- Added a build-and-test CI step that runs `make -j2 tuning build=avx2`, checks
  the normal binary does not expose `LmrBase`, and verifies the tuning binary's
  `uci` option line and `tune` SPSA row for `LmrBase`.
- This closes the gap that allowed tuning-only compile errors to go unnoticed:
  normal builds compile only `constexpr int` parameter definitions.

### TT prefetch ordering cleanup (round 50)

- Moved the three `TT::prefetch(pos.keyAfter(move))` calls in qsearch, ProbCut
  and the main move loop to after legality checks (and root-visit filtering),
  avoiding prefetches for pseudo-legal moves that are immediately discarded.
- No search semantics change; full native tests, UCI conformance 23/23, core
  gate, normal/tuning builds pass, bench remains 3,629,540 nodes. NPS remains
  too variable across runs to claim a speed gain.

### LmrBase bench screen (round 55)

- Tuning-build bench nodes by `LmrBase`: 78→3,917,953; 86→3,914,268;
  90→3,644,572; 94 default→3,629,540; 98→3,559,069; 102→3,394,025;
  110→3,579,553; 120→3,080,348.
- Higher values reduce bench nodes, but **node count is not playing strength**.
  The prior independent LmrBase=100 SPRT screen was not positive, so no value
  was adopted. This is only a cheap screening observation.
- Round 57 preliminary SPRT screen of `LmrBase=120` vs default: 16 pairs,
  movetime 30 ms, seed 17, counts `[0,7,7,2,0]`, score 0.421875, descriptive
  Elo -54.7, paired-bootstrap 95% interval -112.3 to 0, SPRT LLR -0.284 ->
  continue. No adoption; the lower bench node count did not translate into a
  positive screen.

### Aspiration-delta bench screen (round 59)

- Tuning-build bench nodes by `AspWindowStartDelta`: 5→3,540,551; 8→3,606,351;
  10 default→3,629,540; 12→3,961,955; 14→3,476,622; 18→3,601,721;
  22→3,454,611.
- Screened the best plausible low value, `AspWindowStartDelta=5`, with 16
  pairs/movetime 30 ms/seed 17: counts `[0,6,7,3,0]`, score 0.453125,
  descriptive Elo -32.7 (bootstrap interval -88.7 to +32.7), SPRT LLR -0.158 ->
  continue. No adoption and no default change.

### PGO build check (round 67)

- Built the Makefile `make build=avx2` PGO executable and interleaved-benchmarked
  it against the saved nopgo executable: 4 pairs ratio 0.9534, then 8 pairs
  ratio 0.9449 (PGO slower). Restored the nopgo binary.
- No PGO switch adopted; PGO likely needs a representative search profile and
  should be re-evaluated on match time rather than bench NPS alone.

### Clock-mode paired SPRT support (round 76)

- Added `chargeClock` + `UciEngine.bestMoveClock` + `playGameClock` in
  `tools/uci_match.mjs`. Clocks charge actual elapsed wall time per move; an
  expired side is recorded as a `time-loss` result before receiving increment.
- `tools/search_sprt.mjs` now accepts `--clock-base MS --clock-inc MS` as an
  alternative to fixed movetime. The mode is included in the checkpoint pin
  only when used, so legacy movetime records resume unchanged (verified with
  the saved LmrBase=120 record).
- Experiment-index summaries expose `clock` metadata; unit tests cover clock
  charging and index propagation.
- Smoke: 1-pair clocked match at 1000 ms + 10 ms, max 20 plies completed both
  games as ply-limit draws; legacy SPRT record resumed with identical pin.
- Forced clock flag check: 1-pair match at 1 ms base, 0 increment recorded
  `time-loss` for both games (11 and 9 plies), confirming the clock-aware result
  path.
- Round 78 same-engine clock calibration: 8 pairs at 500 ms + 5 ms, max 120
  plies, 13.6 s; counts `[0,1,7,0,0]`, score 0.46875, descriptive Elo -21.7,
  LLR -0.137 -> continue. No time losses; finishes were ply-limit, repetition
  and one checkmate. This is ordinary equal-engine noise.

### Time-management clock screen: tm1=80 (round 79)

- 500 ms + 5 ms, max 120 plies, tuning build, default vs `tm1=80`, 16 pairs
  showed a small positive signal: Elo +10.9, LLR 0.059, no time losses.
- Same pinned screen extended: 32 pairs Elo +16.3, LLR 0.240; 64 pairs Elo
  +13.6, LLR 0.347; 128 pairs counts `[1,11,103,12,1]`, score 0.501953,
  Elo +1.4, LLR -0.098, bootstrap 95% interval -13.6 to +16.3. No time-loss
  games. The signal collapsed with sample size; no adoption and no default
  change.
- Lesson: intermediate positive looks at 16/32/64 pairs are not evidence;
  report the full pre-planned extension.

### Clock-mode compatibility fix for SPSA (round 81)

- The new clock-mode predicates treated missing `clockBase` as a clock run,
  because direct `runSearchSprt` callers like SPSA omit it rather than passing
  null. Changed the checks to nullish (`clockBase != null`).
- Verified a real one-iteration SPSA smoke (`LmrBase`, 1 pair, movetime 30 ms):
  completed and proposed 97, with search-statistics tests passing.

### SPSA clock-mode support (round 83)

- Added optional `--clock-base` / `--clock-inc` to `spsa_search.mjs`, passed
  through each arm's `runSearchSprt` call and included in the SPSA config
  signature only when used. Existing movetime SPSA states keep their signature
  and resumed successfully.
- Smoke: one clocked SPSA iteration (`LmrBase`, 1 pair, 500 ms + 5 ms, max 120
  plies) completed with plus/minus both 0.500 and proposal unchanged at 94.
  SPSA unit tests pass 3/3.

### Clocked SPSA time-management pilot (round 84)

- 3 iterations x 4 pairs/arm, 500 ms + 5 ms, max 120 plies, names `tm0,tm1`;
  proposals progressed tm0 200/63 -> 198/64 -> 197/64 -> 196/65.
- Independent seed-137 screen of `tm0=196, tm1=65`: 16 pairs, counts
  `[0,2,11,3,0]`, score 0.515625, Elo +10.9, LLR 0.059 -> continue, no time
  losses. Inconclusive; no adoption or default change.

### Candidate lineage ledger (round 91)

- Added `tools/search_candidates.mjs` (`tritium-search-candidate-v1`) to record
  a hypothesis, change, parent ref, optional branch, notes and status, and to
  attach saved SPRT/SPSA evaluations (pin, decision, pairs, counts, score, Elo,
  LLR, interval).
- CLI: `new`, `attach`, `status`, `list --dir` (recursive scan, ignores
  unrelated JSON). It never edits defaults or auto-promotes; `accepted` must be
  set explicitly after independent validation.
- Added 2 tests and wired them into CI; CLI create/list smoke verified.

### Quiet-check generation audit (round 94)

- `getQuietChecks` generates only direct checks from the moved piece's attack
  mask; it does not generate discovered checks from moving a blocker off a
  friendly slider line, nor quiet king/blocker discovered checks.
- This is a known-completeness limitation rather than a correctness bug: normal
  search still generates legal moves. A full quiet-check generator or an
  optional `QsFullChecks` candidate would need its own correctness and SPRT
  gates; no default change was made.

### QsFullChecks candidate (round 95)

- Added default-off `QsFullChecks` (0..1) plus `getFullQuietChecks`: generates
  all legal quiet moves and keeps those that give check, covering discovered
  checks and quiet promotions/castling checks missed by the direct generator.
- `tests/position_invariants.cpp` now proves the discovered-rook-check example
  (`4k3/8/8/8/4N3/8/8/K3R3 w - - 0 1`, Nc5) is absent from the direct list but
  present in the full list, and validates every full-list move is legal and
  gives check.
- Bench with `QsFullChecks=1`: 4,059,888 nodes vs 3,629,540 (+11.9%), slower.
  Sixteen-pair movetime-30 screen: counts `[1,5,7,3,0]`, score 0.4375,
  descriptive Elo -43.7 (bootstrap 95% interval -112.3 to +21.7), LLR -0.162 ->
  continue. Not adopted; default remains 0.

### QsDiscoveredChecks candidate (round 101)

- Added default-off `QsDiscoveredChecks` (0..1) and
  `getDiscoveredQuietChecks`: starts from the direct quiet-check list, then
  appends legal quiet checks from enemy-king blocker squares (deduplicated).
  This targets the missing discovered checks at lower cost than brute
  `QsFullChecks`.
- The invariant selftest additionally verifies the discovered-only append finds
  the Nc5 discovered rook check and does not create duplicate moves.
- Bench with `QsDiscoveredChecks=1`: 3,877,701 nodes vs 3,629,540 (+6.8%),
  roughly same NPS. Sixteen-pair movetime-30 screen: counts `[0,4,8,4,0]`,
  score 0.500, Elo 0.0, LLR -0.012 -> continue, 95% interval -65.9 to +65.9.
  Inconclusive; not adopted, default remains 0.

### NMP SPSA pilot and independent screen (round 107)

- 3 iterations x 4 pairs/arm, movetime 30 ms, names `NmpBase,NmpEvalDiv`;
  proposed `NmpBase=4, NmpEvalDiv=150` (default eval divisor 147).
- Independent seed-137 screen: 16 pairs Elo +21.7, LLR 0.093; 32 pairs Elo
  +21.7, LLR 0.176; then 64 pairs counts `[1,18,27,17,1]`, score 0.496094,
  Elo -2.7, LLR -0.081 -> continue, 95% interval -38.2 to +32.7.
- No adoption and no default change; the mid-screen positive signal again
  collapsed when the sample was extended.

### Clocked tm0/tm1 candidate validation (round 112)

- Attempting to resume the earlier seed-137 clocked screen was correctly refused:
  the tuning executable hash changed after adding the quiet-check candidates,
  so the checkpoint pin no longer matched.
- Fresh 64-pair screen with the current tuning binary (500 ms + 5 ms, max 120
  plies, seed 137): counts `[0,10,45,7,2]`, score 0.503906, Elo +2.7,
  LLR 0.005 -> continue, 95% interval -21.7 to +29.9, no time-loss games.
- The 16-pair positive signal did not hold; no adoption and no default change.
