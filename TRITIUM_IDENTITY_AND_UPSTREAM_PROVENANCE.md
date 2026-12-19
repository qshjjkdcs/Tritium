# Tritium Identity and Upstream Provenance

Status: `ESTABLISHED (baseline inspected 2026-12-19)` · Owner: DeepSeek · Review: Astra

## 1. Identity

- The project and the resulting chess engine are named **Tritium**.
- The inherited base engine is **Obsidian**, by Gabriele Lombardo. The name
  "Obsidian" must never be used as the name of the Tritium project, engine,
  executable, GUI, repository, website or release.
- The earlier proposed "ONFA" label is **not** the project or engine name.

## 2. Upstream baseline

| Field | Value |
| --- | --- |
| Upstream repository | https://github.com/gab8192/Obsidian |
| Tag inspected | `v16.0` |
| Commit | `2838ce52c1a3f997cb1175b360cd8c6b2ae6791c` |
| Language / standard | C++17 |
| Protocol | UCI |
| Root license | GPL-3.0 (`LICENSE`) |
| Evaluation | NNUE, default network `net87perm.bin` (trained with `bullet`, https://github.com/jw1912/bullet, on Lc0 data) |
| Tablebase probe | Bundled Fathom (`src/fathom`), MIT license (Copyright Ronald de Man, basil00, Jon Dart) |
| Local reference checkout | `C:\Users\ihfie\Documents\GitHub\Obsidian` (clean, detached at `v16.0`) |

## 3. Provenance and licensing rules

1. Keep the clean upstream reference checkout untouched. Tritium changes live
   only in this repository.
2. When the Obsidian source is imported as the Tritium baseline, preserve all
   upstream licence notices and attribution. Inherited GPL-3.0 code must remain
   GPL-3.0; do not relabel upstream Obsidian or Fathom work as Tritium's
   original work.
3. Record the exact upstream commit/tag, local modifications, build environment
   and baseline benchmarks before modifying inherited code.
4. Keep `src/fathom` (MIT) attribution intact and separate from Tritium code.

## 4. Current state

- The upstream `v16.0` tree has been cloned and inspected (build system,
  `src/` layout, `types.h`, `position.h`, `move.h`, `nnue.h`/`nnue.cpp`,
  `search.h`, `ucioption.cpp`, `main.cpp`, `evaluate.cpp`).
- Obsidian source has **not yet** been imported into this repository. Importing
  the baseline is a Phase 1 (baseline engine) action, after the architecture
  and interfaces are approved.

