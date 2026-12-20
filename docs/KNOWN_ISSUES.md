# Known Issues

Status: `CURRENT` Â· Owner: DeepSeek

| # | Issue | Severity | Status | Next review / trigger |
| --- | --- | --- | --- | --- |
| K1 | No local C++17 toolchain (`g++`, `make`/`cmake`) is installed. | High | RESOLVED | WinLibs MinGW-w64 16.2.0 installed (user scope); engine builds and runs locally |
| K2 | Obsidian v16.0 source not yet imported into this repository. | Info | RESOLVED | Imported on `develop` |
| K3 | No benchmark/tactical harness exists yet; baseline Elo/NPS unknown. | Medium | OPEN | `bench` command + CI exist; first baseline vs Stockfish sf_19 (30 ms/move, 54 games: 0W 31L 23D, ~-227 Elo relative) recorded in EVIDENCE_LOG.md |
| K4 | No automated CI is configured on GitHub for this repository. | Medium | RESOLVED | GitHub Actions CI: build, bench, UCI, perft, ASan/UBSan |
| K5 | The Codex desktop app's "Tritium" project points to an empty clone (`Documents\GitHub\Tritium`), separate from this working copy (`Documents\Tritium`). | Low | OPEN | Reconcile after Phase 1 |

Items here are tracked in GitHub Issues once CI/tooling exists; until then this
file is the source of truth.

| K6 | M6 response probabilities are less calibrated than the uniform prior on real samples. Corrected chronological german11 benchmark: ECE 0.0378 vs uniform 0.0191, logLoss 2.939 vs 3.244, top1 16.67% vs 4.86%. PR #74 frozen isotonic calibration (spent Lichess Jan 2013 data): logLoss 3.012 vs 3.062 incumbent (better) but ECE 0.026 vs uniform 0.013 (still worse) -> no promotion. | Medium | OPEN | Fresh dates/accounts + revised calibration design; calibration split done, no promotion |
| K7 | M2 and M9 are IN DEVELOPMENT pending re-audit after the audit #49 fixes. | Medium | OPEN | ChatGPT re-audit |
| K8 | LLM training techniques: many now UNDER RESEARCH with v1 helpers (labels, curriculum, replay, active learning, warm start, adaptive loss weights, auxiliary targets, PBT/multi-fidelity, teacher distillation, adversarial self-play, best-of-N, verifier-guided, search-augmented, iterative GEU). No NNUE trainer exists yet (self-training pipeline built; trainer is the main gap). | Info | OPEN | Co-work with ChatGPT: build the trainer |
