# Fusion training-target chooser + GPU-work pilots — 2026-12-22

## Training-target chooser (verified in the main Tritium GUI)

Attach now opens **Training model selection** (src/native_gui.cpp) with all nine rows:
Tritium (main model - neural evaluation), Deuterium (sub model - adaptive coach), then
Subsystems::catalog Protium, Helium, Beryllium, Boron, Argon, Fusion, Xenon.

- Availability is refreshed when the view opens from `Subsystems::runCheck(module)`
  (result containing "Unavailable" → Unavailable; main Tritium and Deuterium available).
- Training toggles are available for the trainable targets Tritium, Deuterium, Xenon.
  Other modules show "No trainer yet"; unavailable rows are not trainable.
- Selection persists to `fusion-train-targets.txt` beside the exe as
  `tritium=1|0`, `deuterium=1|0`, `xenon=1|0`; at least one target remains selected.
- The En Croissant attach action is preserved below the table.

UI verification (CUA, 2026-12-22):
- Attach showed all 9 rows with Available statuses.
- Toggled Deuterium OFF → button read Train OFF and file became tritium=1, deuterium=0, xenon=1.
- Toggled it back ON → file returned tritium=1, deuterium=1, xenon=1; window closed.

Worker wiring (tools/fusion_worker.mjs):
- Fusion GUI reads `fusion-train-targets.txt` and appends `--targets ...` when starting the worker.
- `--targets` gates: Tritium GPU cycle + self-play lanes, Deuterium background training,
  Xenon background training; and sync uses only the selected namespaces (comma list
  accepted by fusion_sync.mjs). Unselected targets do not train.
- Short Deuterium-only test (`fusion_cpu_measure.mjs ... 0.35 --targets deuterium`):
  Tritium lanesActive=0, Xenon not-configured, Deuterium completed; worker exit 0.

Gates: UCI conformance 22/22, controller tests 4/4, fusion_sync_regression PASS.

## GPU-work pilots (isolated Blackwell QC; external 250 ms sampler, 95/95, ~5.5 min)

Prior tuned CPU run: first 320 s mean 96.96%, >=90 94.5%, GPU avg 14.2%, max 99%.
Defaults: 300 epochs, label-limit 1024.

| Variant | GPU mean | GPU >=90 samples | GPU max | Result |
|---|---:|---:|---:|---|
| label-limit 4096, 300 epochs | 7.38% | 6.8% | 99% | worse (labelling overhead dominates) |
| epochs 1200, label-limit 1024 | 31.76% | 31.3% | 99% | more GPU but cycle 263.6 s; candidate rejected |

Neither was adopted. Under owner decision 1A GPU utilization is best-effort and must not
trade away training effect/objective or throughput feasibility. Remaining ideas require a
larger network/batch change or GPU-side validation/inference overlap with validation of
strength. Do not fake load.

## Open items

- Availability UI shows status but not a reason string; availability path is real runCheck.
- GPU-work redesign not adopted/validated.
- All Fusion changes from this session remain uncommitted in the working tree.
