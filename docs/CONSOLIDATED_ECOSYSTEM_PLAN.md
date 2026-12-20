# Consolidated Competitive Intelligence Ecosystem — plan & Phase 1 inventory

Source: owner's supplementary master prompt (received 2026-12-21 10:43 NZDT),
stored at `docs/TRITIUM_CONSOLIDATED_MASTER_PROMPT_2026-12-21.md`.
Icon reference: `docs/subsystem_icons_reference.jpeg` (five shapes with eyes).
ChatGPT received the prompt + icon reference via the app at 10:45 NZDT.

Owner direction (2026-12-21): grow the number of plugins/sub-engines; every
sub-engine or plugin gets the exact same home page design as Deuterium with its
own icon from the five-shape reference; work primarily on Deuterium and Tritium,
improving fundamentals.

## Architecture: five subsystems + Deuterium

| Subsystem | Owns | Icon | Status in repo |
| --- | --- | --- | --- |
| Protium | search & tactical intelligence (absorbs old Protium, Lithium, Carbon) | triangle `assets/icons/subsystems/protium.*` | planned — search.cpp / search policies exist, no Protium module yet |
| Helium | opponent intelligence & persistent experience (absorbs Helium, Neon) | pentagon `helium.*` | partial — opponent.cpp, prediction.cpp, strategy.cpp, weakness.cpp, weakness_analysis.cpp, humanlike.cpp, wdl_adapter.cpp |
| Beryllium | specialised evaluation, opening & endgame intelligence (absorbs Beryllium, Nitrogen, Oxygen) | hexagon `beryllium.*` | partial — evaluator.cpp, nnue, wdl_adapter.cpp, tablebase docs |
| Boron | computational resource intelligence | heptagon `boron.*` | partial — timeman.cpp, threads.cpp, search allocation tools |
| Argon | autonomous training, research & optimisation | octagon `argon.*` | partial — tools/nnue_train.py, selftrain*, autodev.mjs, training tooling |
| Deuterium | separate optional human training plugin (unchanged) | cube `assets/icons/deuterium.*` | active |

Every sub-engine/plugin home page must mirror Deuterium's home screen:
dot-wave lattice field (shared `HomeWave`), logo, wordmark, tagline, buttons.
The shape icon files are extracted from the owner's reference: transparent
512px PNG + multi-size ICO for Protium (triangle), Helium (pentagon),
Beryllium (hexagon), Boron (heptagon), Argon (octagon).

## Phases (from the master prompt)

1. **Consolidation and shared foundation** — feature inventory, overlap audit,
   traceability matrix, benchmarks, consolidation plan.
2. **Optimisation infrastructure** — Argon (training/optimisation) + Boron (resources).
3. **Search and opponent intelligence** — Protium + Helium.
4. **Comprehensive evaluation intelligence** — Beryllium (specialised eval,
   opening intelligence, endgame intelligence).
5. **Advanced experimental capabilities** — hybrid search, advanced adaptation,
   specialised neural routing, cross-subsystem optimisation.
6. **Continuous autonomous improvement** — optimise activation policies and simplify.

## Phase 1 — started

- [x] Store the master prompt and icon reference in the repo.
- [x] Extract the five reference-shape icons to `assets/icons/subsystems/`.
- [x] Draft this plan and candidate mapping.
- [ ] Complete the feature inventory: map every old-module capability to its new owner
      (see `docs/FEATURE_TRACEABILITY_MATRIX.md`, skeleton created).
- [ ] Audit existing implementations and mark implemented / tested / planned / experimental.
- [ ] Define shared foundation interfaces, activation flags and default-off zero-overhead behaviour.
- [ ] Baseline benchmarks (equal hardware/time control) before consolidation changes.

## Open points

- The old ten-module specification text is not in this repo (only the new prompt is).
  The mapping Protium+Lithium+Carbon → Protium, Helium+Neon → Helium,
  Beryllium+Nitrogen+Oxygen → Beryllium, Boron, Argon is taken from the prompt.
  CHATGPT_COWORK_BRIEF / ARCHITECTURE_REVIEW should confirm the original names.
- Nothing from the old modules may be silently discarded: every capability gets a
  row in the traceability matrix with status + evidence.
- Deuterium stays a separate, optional plugin; disabled in engine-vs-engine games.

## UI: sub-engine / plugin home pages

- Reference implementation: Deuterium desktop home (`src/deuterium_gui.cpp`) built on
  shared `src/home_wave.h`.
- Each new sub-engine home: same layout/metrics (logo, wordmark, tagline, buttons),
  own name + tagline + shape icon (subsystem PNG/ICO).
- Deuterium: "DEUTERIUM — ADAPTIVE CHESS TRAINING SUB-ENGINE" (current).
  Planned taglines: Protium — search & tactical intelligence; Helium — adaptive opponent
  intelligence; Beryllium — specialised evaluation; Boron — computational resource
  intelligence; Argon — autonomous training & optimisation.
- Adoption order mirrors the roadmap: Argon, Boron, Protium, Helium, Beryllium.
