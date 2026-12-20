# New objectives (owner, 2026-12-21 ~11:50 NZDT)

Added to the primary goal alongside the Tritium/Deuterium improvement goal:

## 1. Self-training acceleration techniques

Scope: make Tritium's self-training loop (tools/nnue_train.py, tools/selftrain*.mjs,
training_dataset.mjs, the training acceleration helpers) measurably faster per
useful training result.

Rules (existing, see docs/TRAINING_ACCELERATION_PLAN.md):
- profile + baseline first; never claim a speedup without measurement;
- advanced techniques behind flags; no paid cloud without owner approval.

Open items from the existing plan: mixed precision / hardware path is DEFERRED;
dataset pipeline v2 timing (58/53/54 ms vs 132/98/99 ms on the duplicate fixture);
warm cache 0.27/0.15 s vs cold 11.0 s.
Next: re-measure the data path on real corpus, profile nnue_train.py, record
before/after numbers.

## 2. LLM training techniques

Scope: apply LLM-style training techniques where they help the engine:
knowledge distillation from strong teachers (multi-teacher scores, WDL,
agreement), curriculum learning, prioritized replay, auxiliary objectives,
active learning, meta-learning, population-based training, continual learning,
quantization-aware training, etc. (see tools/*.mjs + feature_flags.mjs;
all advanced flags off by default).

Next: pick 1-2 techniques, run a controlled experiment with fixed data/compute,
record the result honestly (including negative results).

## 3. The NNUE tutor

Owner named "the NNUE tutor" as a new objective (2026-12-21). No prior written
definition exists in the repo.

Working interpretation to confirm with the owner: an NNUE-powered teaching
layer for Deuterium's human training — using Tritium's NNUE evaluation to
explain positions/moves to the learner (why this move is better, threat/
weakness hints, after-game explanations) rather than just playing moves.
Open questions: exact surface (Deuterium home? game screen? post-game
review?), what it should say, and how it relates to the existing coach.

Until confirmed: do not build a big feature; collect ideas + link to
Deuterium's trainer/coach docs (docs/DEUTERIUM.md, docs/DEUTERIUM_HOME.md).

## Verification state (round 5)

- v0.1.35 is the single canonical exe (SHA-256 1AD567...0626), main + develop +
  release aligned.
- tools node_modules reinstalled; `node tools/uci_conformance.mjs Tritium.exe`
  -> 22/22 checks passed on v0.1.35.
- `tests/deuterium_home.cpp` (merged calibration + auto-attach) passes (exit 0).
