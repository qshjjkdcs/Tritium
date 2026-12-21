# Archived goal — Fusion training / utilisation / sync (2026-12-21 → archived 2026-12-21 ~21:40)

Goal id: goal-33544d21-67a1-4345-926e-7e4f736afd94 (revision 14). Owner asked to save this goal and
start a new one focused on meaningfully refining the main engine's code.

## Scope (as pursued)

- **CPU/GPU utilisation** (first priority): Fusion UI 95/95 targets, CPU stability, sustained GPU
  usage. Findings: removed duplicate UI Job Object CPU cap (worker jobcap single 95% cap;
  v0.1.81 candidate), overlap self-play lanes during GPU cycle, 200 ms GPU probe, GPU 95% is not
  reachable with current tiny full-batch NNUE (300 epochs avg 30% max 57%, 1000 epochs avg 41%
  max 58%; docs/FUSION_GPU_UTILIZATION_EXPERIMENTS_2026-12-21.md). CPU measurements still
  inconsistent across runs (86.7–89.8% avg short; 72.4% avg 3-min). Default epochs set 300,
  validation games 32 (8-game CI ±137 Elo too wide). hparam reward persistence fixed.
- **Automatic sync**: tools/fusion_sync.mjs GitHub fusion-sync release, namespaces tritium-nnue-*,
  deuterium-*, xenon-*, sha-verified, cache-busted manifest; engine prefers
  fusion-runs/nnue/active.bin; pulled remote Tritium candidates run through fusion_validate gate.
  End-to-end single-machine test passed through rejection; remote restored in-sync.
- **Deuterium/Xenon separate training** from main Tritium engine (own files/namespaces/gates/jobs);
  separation status/test still needed.
- **Advanced learning/meta-learning** brief (docs/ADVANCED_LEARNING_PIPELINE_BRIEF_2026-12-21.md):
  multi-teacher distillation etc; real meta-learning pipeline module implemented
  (tools/fusion_meta_pipeline.mjs, synthetic test) but not wired to live UCI opponents; LR/epoch
  bandit renamed tools/fusion_hparam_search.mjs (HPO only).
- **Xenon / En Croissant bug** (Part E): attach gates Xenon boost timing (Boost ×1.5, Maximum ×2.0),
  initial interactive UCI tests (attached, Normal/Boost/Maximum) all returned bestmove — not
  reproduced; docs/XENON_ENCROISSANT_BUG_INVESTIGATION_2026-12-21.md.
- **Current focus at archive time**: fixing the training pipeline (data, labels, statistically
  powered validation, promotion, sync, reliability); main-engine search/Elo tuning was not the
  focus.

## Release state at archive time

- Latest public release: **v0.1.80** (79 builds listed on Pages).
- Unreleased develop work: v0.1.81 candidate (single CPU cap + 200 ms probe + GPU util UI),
  32-game validation default, 300-epoch default, hparam fixes, Xenon investigation, docs.

## Rules that still apply

- Repo qshjjkdcs/Tritium is PUBLIC — never put the owner's name in public files.
- Release gate: no release unless verified against CPU/GPU/sync/separation requirements; state
  measured evidence; don't claim fixed if unmet.
- No hidden PowerShell Invoke-WebRequest setup (Defender ML false positives); no admin.
- Protect concurrent dirty files (BENCHMARKS/uci_conformance.json).
- Main is checked out in %TEMP%\tritium-main-pages; don't run main git ops from develop cwd.
