# Search Campaign SC-20261228-01 — QsStalemate non-inferiority

Status: pre-registered before outcome collection
Date: 2026-12-28
Baseline commit: `e58fe21` (research branch `research/search-development-2026-12-28`)

## Identity

- Candidate option: `QsStalemate=1` vs default `0` in `Tritium-tuning.exe`.
- Engine SHA-256:
  `F65402167363F11CF72475C13A7F253D9285525CBAAA61B01FEC92A57BB14378`
  (size 33,626,112 bytes, local WinLibs avx2 nopgo-style build).
- Default net `net89perm.bin` SHA-256:
  `B7ABA52339040FD65F66B18E8E84A079F8BAD19746A1633A65818CCFEC358B8F`.
- Options pinned by match record: Threads 1, Hash 64, MultiPV 1, HumanLike
  false, Contempt 0, ModularEval false, Move Overhead 10, plus
  candidate-side `QsStalemate=1`.

## Hypothesis and claim

`QsStalemate=1` performs a full legal-move check at otherwise-unresolved quiet
qsearch leaves and returns a draw for true stalemate. This addresses a known
horizon correctness issue. The candidate is only worth default-enabling if it
does not materially reduce playing strength at a practical time control.

**Pre-registered acceptance claim:** non-inferiority at a **−15 Elo margin**,
measured by a fixed 256-pair real-clock match. The candidate passes this
strength gate only if the paired-bootstrap 95% Elo interval lower bound is
greater than **−15 Elo** (and the point estimate is reported with the full
interval). Correctness preconditions and stability gates must also pass.

## Design

- Opponents: identical `Tritium-tuning.exe` binary; only candidate side gets
  `QsStalemate=1`. Paired colour-reversed opening games.
- Openings: repository `BENCHMARKS/clock_pilot/openings.json`.
- Time control: `--clock-base 500 --clock-inc 5`, max 120 plies.
- Seed: **211** (new independent seed; not used in earlier QsStalemate screens).
- Fixed budget: **256 pairs** (`minPairs=maxPairs=256`), fixed seed. Do not
  stop early for a favourable intermediate look. SPRT boundaries are set wide
  (`elo0=-100, elo1=100`) so they do not select the sample; the paired
  bootstrap interval is the pre-registered gate.
- Match record output: temp file
  `tritium_campaign_SC-20261228-01_qsstalemate.json` (not committed with local
  absolute paths).

## Correctness and cost preconditions before looking at strength outcomes

1. Native tests/build and UCI conformance must pass.
2. On FEN `8/8/8/8/8/8/2Q5/k2K4 w - - 0 1`, depth 1, MultiPV 40, the
   `c2b3` stalemate line must move from cp32 by default to cp0 with
   `QsStalemate=1`. (Checked before match: observed cp32 -> cp0.)
3. Bench node count should remain 3,629,540 for both default and candidate; if
   NPS/overhead is materially worse, that is recorded as an efficiency cost
   regardless of the strength gate.
4. No illegal bestmove, crash, hang, or unexplained time-loss asymmetry.

## Decision rule

- **Pass for review toward default-enabling**: correctness passes, time-loss
  asymmetry absent, bench node count unchanged, and the 256-pair paired
  bootstrap 95% Elo lower bound is **> -15 Elo**.
- **Fail / do not enable**: lower bound ≤ -15 Elo, any correctness failure, or
  material stability problem.
- **Unresolved**: incomplete match or invalid record. Do not convert an
  incomplete run into a claim.
- Passing is a non-inferiority result, not evidence of a strength gain. Any
  default change still requires normal review/test gates and an explicit
  change record.

## Outcome

To be filled after the fixed 256 pairs and correctness checks complete.
