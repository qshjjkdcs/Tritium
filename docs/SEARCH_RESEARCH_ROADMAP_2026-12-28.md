# Tritium Search Research Roadmap — 2026-12-28

Status: active research roadmap
Baseline: `origin/develop` commit `e58fe21`
Isolated branch: `research/search-development-2026-12-28`

## Scope and coordination

This branch is based on the current `origin/develop`. The shared checkout at
`Documents/Tritium` is on a diverged local `develop` with uncommitted and
untracked engine/Fusion/GUI/NNUE work; it is intentionally left untouched.
No DeepSeek working file is modified here.

The previous search-development records remain authoritative evidence. In
particular see `docs/SEARCH_DEVELOPMENT_AUDIT_2026-12-28.md`.

## Verified baseline at `e58fe21`

- Normal and `DO_TUNING` builds succeed in the local WinLibs toolchain.
- Native selftests pass; UCI conformance passes 23/23; core gate passes
  110 positions / 3,060 branches / 91,005 leaves.
- Differential perft matched chess.js for 200/200 positions at depth 3 (seed 99),
  in addition to earlier depth-2/3 samples.
- UCI malformed-command fuzz processed 120 commands and stayed responsive.
- Default `bench`: 3,629,540 nodes.
- Interleaved NPS vs v0.1.89 was ratio 0.999. PGO measured slower (~0.95).
  No engine throughput improvement is currently claimed.
- Public release remains v0.1.89. Later correctness/tooling commits are not
  released and no tag was created.

## Current architecture (verified from source)

- TT-backed PVS/negamax alpha-beta search with aspiration windows, null-move
  pruning, reverse futility/razoring, ProbCut, LMR/history reductions, singular
  extensions, optional check extension, late-move pruning, futility pruning,
  SEE pruning, and quiescence search with captures plus direct quiet checks.
- TT uses depth/age/PV replacement tags, ply-adjusted mate scores, and a
  rule50-dependent key. `RootMove` state is now initialized and interrupted
  MultiPV output is guarded against sentinel scores.
- NNUE: Obsidian-derived network with king buckets, incremental accumulators,
  pawn/non-pawn correction histories, and count-based insufficient-material
  draws. Modular evaluator path is default-off.
- Time management uses position/score/stability/node-share factors (`tm0`-`tm6`,
  `lol0`, `lol1`) and a floor of 1 ms for maximum time.
- Lazy-SMP-style search threads, shared TT, stop/ponder synchronization.
- Runtime tuning is isolated in `Tritium-tuning` (`DO_TUNING`); normal builds
  expose no tuning parameters.

## Research infrastructure already present

- `tools/search_sprt.mjs`: colour-reversed paired pentanomial SPRT with pinned
  engine/eval/options/openings, checkpoint/resume, bootstrap intervals.
- `tools/spsa_search.mjs`: deterministic normalised SPSA with bounded
  perturbations, optional clock mode, per-arm match records.
- `tools/search_experiments.mjs`: recursive index of SPRT/SPSA records.
- `tools/search_candidates.mjs`: hypothesis/parent/change lineage ledger with
  attached SPRT/SPSA evidence; no automatic promotion.
- `tools/bench_repeat.mjs`: repeated and interleaved A/B NPS comparisons.
- `tools/uci_match.mjs`: fixed-movetime and real-clock match loops.
- CI builds native+tuning variants and runs search/Fusion integrity tests.

## Confirmed dead ends / do not repeat blindly

All candidates below remained default-off and no default changed.

| Candidate | Result / decision |
| --- | --- |
| `LmrBase=100` | 16 pairs: Elo -10.9, LLR -0.057, continue |
| `CheckExt=1` | 16 pairs: Elo -21.7, LLR -0.055, continue |
| `QsStalemate=1` (full legal check) | 32 pairs: Elo -10.9, LLR -0.135, continue |
| SPSA LMR proposal `97,305` | independent 16 pairs: Elo -21.7, LLR -0.081, continue |
| `LmrBase=120` (bench-selected) | 16 pairs: Elo -54.7, LLR -0.284, continue |
| `AspWindowStartDelta=5` (bench-selected) | 16 pairs: Elo -32.7, LLR -0.158, continue |
| `QsFullChecks=1` (brute full legal quiet checks) | +11.9% bench nodes; 16 pairs Elo -43.7, LLR -0.162, continue |
| `QsDiscoveredChecks=1` (blocker discovered checks) | +6.8% bench nodes; 16 pairs balanced, LLR -0.012, continue |
| `tm1=80` (clock 500+5) | 128 pairs: Elo +1.4, LLR -0.098; early positive collapsed |
| clocked SPSA `tm0=196,tm1=65` | fresh 64 pairs: Elo +2.7, LLR 0.005; no adoption |
| SPSA NMP proposal `NmpEvalDiv=150` | 64 pairs: Elo -2.7, LLR -0.081; no adoption |
| PGO bench-built binary | interleaved NPS ~5% slower than nopgo |

Repeated pattern: 16/32-pair positive leads collapsed by 64/128 pairs. Do not
promote from a small-screen positive; report the full extension if one is started.

## Prioritised research plan

### P0 — statistical methodology and campaign protocol (next)

1. Audit the SPRT mean/variance/pseudocount math and stopping boundaries with
   simulation: empirical false-accept rate, false-reject rate, and calibration
   under the null. This is independent of any engine candidate.
2. Formalise a pre-registered campaign record: hypothesis, one primary time
   control/opening set/seed, stage goals, max pair budget, and a rule that
   exploratory looks never count as confirmation. Include a fixed independent
   validation seed and longer-control check before adoption.
3. Define a multiple-testing/selection correction for candidate screening and
   record retractions rather than silently discarding failed leads.

### P1 — conventional alpha-beta efficiency and correctness

Prioritise candidates whose benefit is measurable at fixed time or fixed nodes,
with tactical and cost gates:

- Efficient horizon stalemate detection: a cheap legal-move-existence test that
  avoids full move generation at every quiet leaf. Must not regress normal eval
  or bench tree; screen after correctness tests.
- Search pruning/horizon issues: use static analysis + targeted positions
  before any match. `QsFullChecks`/`QsDiscoveredChecks` are documented negative
  results; only revisit if a materially cheaper formulation is proposed.
- Move-ordering/history: diagnose quiet history contribution and candidate
  ordering by node reductions at fixed depth; do not adopt node-count-only wins.
- TT/profile work: cache locality and prefetch order already partly cleaned.
  Any NPS claim needs interleaved medians; no single-run claims.

### P2 — automated parameter search and evolutionary research

- Use SPSA at small scale only for candidate generation; require fresh-seed
  confirmation and independent extended validation.
- Tune parameter groups with interpretable effects (time management under clock
  controls, reduction thresholds), never correctness invariants.
- Add experiment lineage from `search_candidates.mjs`; keep unexplained/failed
  candidates with lessons. Do not spend compute screening bench-only leads
  without a strength rationale.

### P3 — NNUE and training co-evolution

- Hold weights/search configuration fixed in separate experiments.
- Audit evaluation calibration and uncertainty only where it can feed search
  allocation; avoid changing the existing weights without evidence.
- Training work is secondary until a search candidate needs a specific
  evaluation signal; coordinate with DeepSeek's active NNUE work.

### P4 — NNUE-guided MCTS/hybrid research (later, isolated)

- Only after a reliable alpha-beta baseline and P0 methodology.
- Start with a minimal standalone NNUE-guided PUCT/MCTS prototype using
  calibrated cp->score mapping; no raw alpha-beta bounds mixed with MCTS
  averages.
- Tactical verification fallback and explicit overhead accounting before any
  integration consideration; default remains conventional alpha-beta.

### P5 — meta-evolution and learned controllers (deferred)

- After reliable candidate infrastructure and sufficient labelled history.
- Contextual-bandit experiment selection only after calibrated SPRT/false-rate
  reporting; never let controllers alter acceptance gates.

## Immediate next milestone

**M-SR1: statistical calibration and pre-registered campaign protocol.**
Deliver a simulation audit of `sprtPentanomial`, a written campaign template,
and tests demonstrating null calibration / decision error rates. This is
prerequisite for spending more match compute on search candidates.

Then select one P1 candidate with a pre-registered budget. No default change
without independent correctness, stability, and extended statistical gates.

Status after first execution:

- M-SR1 simulation/template landed in `c38bb72`. Key result: the 0→5 Elo SPRT
  is essentially unresolved at 50–512 pairs (with +5 true Elo, 0/5000 accepted
  at 512 pairs in the simulation model); +20 Elo resolves near 2,000 pairs.
- Campaign `SC-20261228-01` pre-registered and completed a fixed 256-pair
  clocked non-inferiority test of `QsStalemate=1`. Correctness precondition and
  bench stayed valid, but 95% Elo interval was -19.02 to +1.36, below the
  pre-registered -15 lower-bound gate. **Candidate not enabled; default remains
  0.** See `docs/SC-20261228-01-QsStalemate-noninferiority.md`.
- Methodological correction: wide SPRT boundaries do not prevent a printed
  boundary label at fixed n; use `minPairs=maxPairs` for fixed-sample gates and
  use the pre-registered interval gate, not the final SPRT label.
- SC-20261228-02 then tested a cheaper `QsStalemateFast` implementation: 256
  fresh-seed pairs gave Elo -4.07, 95% interval -13.58 to +5.43, passing the
  pre-registered -15 Elo non-inferiority gate. Default-on enablement and
  KQK core-gate regression landed in `f1a909d` (research branch only).
  This is non-inferiority/correctness evidence, not a claimed Elo gain.
- Review PR: https://github.com/qshjjkdcs/Tritium/pull/104 (against `develop`).
- Clock-mode game records now include `elapsedMs` and per-side `remainingMs`
  (including time-loss games), so future search-efficiency claims can be checked
  against actual time usage. Smoke-tested with a 1-pair clocked search_sprt
  match and the 12 relevant unit tests.
- Added `tools/campaign_gate.mjs`: evaluates fixed pair count, paired-bootstrap
  lower Elo bound, and optional zero-time-loss requirement from a saved SPRT
  record. Verified it reproduces SC-02 `pass: true`; test wired into CI.
- Efficiency probe (not adopted): batching the top-of-node
  `Threads::isSearchStopped()` atomic check to every 64 nodes (same mask as
  node-limit checks; mid-loop stop checks unchanged). Separate candidate branch:
  10 interleaved bench runs gave median 1,290,736 vs 1,292,343 NPS, ratio
  **0.9988** — no gain. Candidate discarded; defaults unaffected.
