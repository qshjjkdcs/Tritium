# Tritium subsystem improvement programme (owner direction, 2026-12-20)

**Owner direction:** preserve Obsidian 16.0 as a frozen comparison baseline and
independently improve every major subsystem. Ultimately, Tritium must demonstrate
its own measurable playing-strength gains through controlled testing.

## Rules

- Baseline: Obsidian 16.0 frozen (see BENCHMARKS/OBSIDIAN_BASELINE.md); never modify it.
- One candidate change at a time; pre-register the hypothesis, commit, binary hashes,
  openings, time control and analysis before playing (BENCHMARKS/PAIRED_ELO.md,
  BENCHMARKS/clock_pilot/ harness from PR #75).
- No strength claim without the controlled paired test (paired openings, colour reversal,
  pair-bootstrap interval); a pilot is a pilot.
- Record negative results; do not promote on noise.
- Every subsystem improvement ships with tests and is measured independently
  (unit / fixture / controlled match as appropriate).

## Subsystems and candidate improvements

| Subsystem | Current state | Candidate improvement | Measurement |
|---|---|---|---|
| Evaluation / NNUE | Obsidian-derived NNUE; network net87perm.bin | stronger NNUE network; feature/quantisation checks | fixed-depth node parity + paired match |
| Search | alpha-beta, aspiration, LMR etc. from upstream | smarter pruning / extensions; SEE refinement | nodes-to-depth, paired match |
| Move ordering | upstream + history/killers | better candidate prioritisation | nodes-to-depth, paired match |
| Time management | fixed movetime runner; optimum cap 0.025 | intelligent allocation | registered paired clock pilot (done: 0.032 worse, keep old) |
| Opening book | none | optional lightweight book | paired match with book on/off |
| Opponent modelling | M5–M8 / M16 prototypes | prediction accuracy, exploitation | holdout metrics + adaptive-play match |
| Training pipeline | training-acceleration v1 modules | trainer integration, data scaling | timings + measured improvements |
| GUI / distribution | GUI, donation opt-in, exe build | platform parity, packaging | per-platform build checks |

## Status

- Done: time-allocation candidate (0.025→0.032) measured, −10.43 Elo, **rejected**.
- Next: pick one candidate in evaluation/search/move ordering, pre-register, run
  the paired harness. All claims must be controlled-test backed (see BENCHMARKS/).
