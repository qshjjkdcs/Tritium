# Pre-registered Search Campaign Template

Use this record before launching a candidate screen. Fill every field before
looking at match outcomes; exploratory checks are labelled and do not count as
confirmation.

## Identity

- Campaign ID: `SC-YYYYMMDD-NN`
- Parent research record: `docs/SEARCH_DEVELOPMENT_AUDIT_2026-12-28.md`
- Candidate lineage ledger: `...`
- Baseline commit / engine SHA-256:
- Candidate commit / engine SHA-256:
- Author / date:

## Hypothesis

- Problem statement:
- Proposed mechanism and expected effect direction:
- Expected effect magnitude (Elo or correctness/performance claim):
- Alternative explanations / failure modes:
- Minimum externally meaningful effect:

## Pre-registered design

- Primary metric: paired pentanomial SPRT decision and descriptive Elo/interval.
- SPRT: `elo0=`, `elo1=`, `alpha=`, `beta=`, `pseudocount=`, `minPairs=`,
  `maxPairs=`.
- Primary openings, seed and engine/eval/option pin:
- Threads / Hash / Move Overhead / time control / maxPlies:
- Correctness gates required before match:
- Stage-C performance screen (nodes, NPS, memory):
- Independent confirmation seed/opening set and target budget:

## Budget and stopping

- Maximum exploratory pairs:
- Maximum confirmation pairs:
- Stop immediately only for: boundary decision after `minPairs`,
  correctness/stability failure, or a pre-declared hard cost cap.
- No unplanned extension based on positive-looking results. Any extension is a
  new labelled exploratory look and is reported with the full sequence.

## Possible outcomes

- Accept H1: candidate shows expected improvement at the pre-registered level;
  still requires independent confirmation before default promotion.
- Accept H0: candidate not better than elo0 at the registered error rates.
- Continue at maxPairs: **unresolved**, not evidence of no effect.
- Correctness failure: reject immediately and record.
- Performance regression: record cost; do not claim strength benefit.

## Outcome (fill after)

- Correctness/perf:
- Pairs / counts / score / Elo / 95% interval / LLR / decision:
- Were the pre-registered conditions met?
- Outcome status: proposed / screening / inconclusive / rejected / accepted
- Limitations and next action:

## Reference

`docs/SPRT_CALIBRATION_AUDIT_2026-12-28.md` documents the current model-based
power limitations: the 0→5 Elo boundary usually needs thousands of pairs, and
50–512 pairs is only useful for large effects or correctness/performance
screening.
