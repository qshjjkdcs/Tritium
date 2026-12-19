# Teacher Engines

Status: `DRAFT (Phase 0)` · Owner: DeepSeek · Review: Astra

## 1. Purpose

Tritium's distillation/training targets must come from multiple external
teacher engines demonstrably stronger than the current Tritium champion under
the specific training conditions. Self-play alone or a single teacher does not
satisfy the requirement.

## 2. Registry (empty — no teachers validated yet)

Each teacher must record: exact engine and network version; source/binary
digest; licence and usage terms; hardware; threads; hash; search settings;
time control or node budget; opening conditions; benchmark opponent set;
sample size; strength estimate and confidence interval; target types supplied;
known biases; calibration method; last-validation date; approval status.

## 3. Requirements

- Use more than one teacher where feasible, with architectural/style diversity.
- Revalidate teacher strength as Tritium improves; retire teachers that are no
  longer stronger or useful.
- Never blindly average raw centipawn scores across engines; keep teacher
  evaluations, search scores, WDL, move preferences, PVs and game outcomes as
  distinct target types.
- The student is benchmarked independently against fixed opponents and
  held-out positions; agreement with a teacher is not proof of strength.

## 4. Status

- Stockfish, Leela Chess Zero and other credible engines are candidates to
  investigate, not assumed stronger until benchmarked. **NOT STARTED.**

