# Search Campaign SC-20261228-02 — QsStalemateFast non-inferiority

Status: pre-registered before outcome collection
Date: 2026-12-28
Baseline/candidate source commit: `53f1791` on
`research/search-development-2026-12-28` (parent `e58fe21`)

## Identity

- Candidate option: `QsStalemateFast=1` vs default `0` in
  `Tritium-tuning.exe`.
- Candidate engine SHA-256:
  `186FCF2485C09F8B08FF8B1AFB0EFE03E06BC64B50ABA64FE5A8A19E08B055F0`
  (33,628,672 bytes, local WinLibs avx2 nopgo-style build).
- Default net `net89perm.bin` SHA-256:
  `B7ABA52339040FD65F66B18E8E84A079F8BAD19746A1633A65818CCFEC358B8F`.
- Pinned options: Threads 1, Hash 64, MultiPV 1, HumanLike false, Contempt 0,
  ModularEval false, Move Overhead 10, plus candidate-side `QsStalemateFast=1`.

## Hypothesis and pre-registered claim

The original `QsStalemate=1` full legal-move check fixed horizon stalemate
accuracy but its 256-pair SC-20261228-01 result (Elo -8.82, 95% interval
-19.02 to +1.36) missed the pre-registered -15 Elo lower-bound gate.

`QsStalemateFast` is a materially cheaper candidate: when qsearch has found no
legal generated move, it first tests king moves, then enumerates only quiet
moves (`ADD_QUIETS`) because legal captures/checks were already counted by
`foundLegalMoves`. This is a new candidate and requires a new pre-registered
test.

**Pre-registered gate:** paired-bootstrap 95% Elo interval lower bound
**> -15 Elo** over a fixed **256-pair**, fresh-seed **307** match at 500 ms +
5 ms, max 120 plies, paired colour-reversed openings from
`BENCHMARKS/clock_pilot/openings.json`. `minPairs=maxPairs=256`; do not stop
early for a favourable look. SPRT parameters remain the normal `0→5 Elo`,
`alpha=beta=0.05`, `pseudocount=0.1`; the SPRT label is diagnostic only because
256 pairs has low power for +5 Elo. The pre-registered acceptance statistic is
the paired-bootstrap interval.

## Preconditions (checked before outcomes)

- Build passed for normal + tuning executables; native test target passed;
  UCI conformance 23/23; core gate passed.
- KQK precondition on FEN `8/8/8/8/8/8/2Q5/k2K4 w - - 0 1`, depth 1, MultiPV 40:
  `c2b3` is cp32 by default and cp0 with `QsStalemateFast=1`.
- Default and candidate bench node count: 3,629,540 (unchanged).
- 4 interleaved bench NPS samples: default median 1,286,844; fast median
  1,282,325 (ratio ~0.996; expected noise, no claimed speedup).

## Decision rule

- Pass for review toward default-enabling only if correctness/stability gates
  pass, no unexplained time-loss asymmetry, and the paired 95% lower bound
  > -15 Elo.
- Otherwise do not enable. Do not alter the margin or seed after seeing data.
  A pass is non-inferiority evidence, not a strength-gain claim.

## Outcome

Completed fixed 256-pair match (512 games), seed 307, 500 ms + 5 ms, max 120
plies, 443.1 s.

- Counts `[2,23,210,21,0]`; score 0.494140625; descriptive Elo **-4.07**;
  paired-bootstrap 95% interval **-13.58 to +5.43**; SPRT LLR -1.351 ->
  continue (diagnostic only); no time-loss games.
- **Pre-registered non-inferiority gate passed:** 95% lower bound -13.58 is
  greater than the predeclared -15 Elo margin. This is non-inferiority
  evidence, not a strength-gain claim.
- Correctness/stability preconditions passed: KQK stalemate `c2b3` cp32 -> cp0;
  bench nodes unchanged at 3,629,540; UCI conformance 23/23; core gate passed.
- **Decision: enable QsStalemateFast by default on the research branch, subject
  to a final default-on build/test pass and a core-gate regression.** This
  does not establish safety at a tighter than -15 Elo margin.
- Default-on enablement and the core-gate KQK stalemate regression landed in
  `f1a909d`. Final default-on build: native tests pass, UCI conformance 23/23,
  core gate 110/3,060/91,005 with new stalemate check, bench 3,629,540 nodes.
- Post-enable independent cross-check: 80 deterministic random legal positions,
  depth 4, compared the default `QsStalemateFast=1` against the old full
  legal-check path (`QsStalemate=1`). Best move, score and node count matched
  **80/80**. No differences were found.
- The cross-check is now re-runnable:
  `node tools/qs_stalemate_crosscheck.mjs --engine ./Tritium-tuning.exe --count 80 --depth 4`
  (uses deterministic positions; exits non-zero on any mismatch).
- Extended equivalence run: `--count 300 --depth 4` matched **300/300** positions
  on exact bestmove, score and node count (4.1 s).
- Gate check is automated and reproducible:
  `node tools/campaign_gate.mjs --record <sprt.json> --expected-pairs 256 --min-lower-95 -15 --require-zero-time-loss`
  returns `pass: true` for the SC-02 record.

### Independent record check, 2026-12-29

The original checker accepted 256 empty game arrays with a cached
interval. Recomputing from complete colour-reversed games rejects that
fixture. The actual SC-02 JSON (SHA-256
BAADC04452022D1448172FBABDC610750BAEBC71A6DF08FD9F14F7C2E25B7A88)
passed the revised checker. A separate replay with playLine verified all
512 results, reasons and ply counts at the 120-ply cap. The opening hash
and seed-307 schedule matched. The 256 pairs reuse 50 openings. As an
exploratory sensitivity check, resampling all pairs of each opening
together (50 draws with replacement per replicate in first-seen order,
paired_clock.rng(), 10000 replicates, pooled score converted to Elo,
sorted indices 249 and 9749) gave [-13.69, +5.49]. The registered pair
interval remains [-13.58, +5.43]. Neither establishes a strength gain.
The gate checks reported outcomes. Legal replay and original wall-clock
measurement remain separate checks.
