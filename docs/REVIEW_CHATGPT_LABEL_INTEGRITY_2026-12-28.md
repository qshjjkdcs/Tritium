# Review: ChatGPT Fusion label-integrity patch (2026-12-28)

ChatGPT's isolated commit `6ea0c99` on `review/label-integrity` was reviewed
and cherry-picked onto the current search-development head as **`f7e6e5c`**.
The original author/date metadata was preserved (the shared repository identity
is `qshjjkdcs`). No C++ engine change is part of this patch.

## What it changes

- `tools/fusion_label_search.mjs`
  - Validates FEN positions and rejects side-to-move mismatches.
  - Accepts only the final exact score at the requested depth and skips mate
    scores; rejects invalid/missing output.
  - Pins label output to teacher engine SHA-256, optional EvalFile SHA-256,
    depth, rows, batch and target convention. Resumption with a different
    configuration or a truncated/duplicated output is refused.
  - Requires engine confirmation that an explicitly requested EvalFile loaded
    and checks that the teacher binary/net did not change during the run.
  - Skips checkmate/stalemate positions and validates every returned bestmove.
- `tools/fusion_cycle.mjs`
  - Writes each cycle's labels into a fresh per-cycle scratch directory, so a
    failed/interrupted previous batch cannot be merged into a later cycle.
  - Verifies the labelled rows against the submitted FEN set and provenance
    hashes before moving the batch into place.
- `tools/uci_match.mjs`
  - `UciEngine.init()` can now pass every option-response line to a callback
    used to confirm EvalFile loading. Existing callers are unaffected.
- `tests/fusion_label_integrity.test.mjs`
  - 3 new tests covering score validation, resumability pins and interrupted
    cycle isolation.

## Review verification

- The three new tests pass in the original review worktree and after
  cherry-picking onto current develop.
- Existing `fusion_evalfile.test.mjs` passes alongside them.
- Broader Fusion test set (excluding an environment-dependent skipped test):
  **47 pass, 1 skipped, 0 fail**.
- `node --check` passes for the three changed JS modules.
- Added a CI build-and-test step running the label-integrity tests with
  `TRITIUM_TEST_ENGINE=./Tritium`.

## Compatibility notes

- Existing stored Fusion `labelled.jsonl` stores are not migrated or rejected;
  validation applies to the newly produced label batch and resume outputs.
- Old unversioned label outputs lacking the new provenance fields are
  deliberately rejected and require a fresh `--out`; this is an integrity
  requirement, not a silent migration.
- No public version/tag was created.
