# Known Issues

Status: `CURRENT` · Owner: DeepSeek

| # | Issue | Severity | Status | Next review / trigger |
| --- | --- | --- | --- | --- |
| K1 | No local C++17 toolchain (`g++`, `make`/`cmake`) is installed. | High | RESOLVED | WinLibs MinGW-w64 16.2.0 installed (user scope); engine builds and runs locally |
| K2 | Obsidian v16.0 source not yet imported into this repository. | Info | RESOLVED | Imported on `develop` |
| K3 | No benchmark/tactical harness exists yet; baseline Elo/NPS unknown. | Medium | OPEN | `bench` command + CI exist; first baseline vs Stockfish sf_19 (30 ms/move, 54 games: 0W 31L 23D, ~-227 Elo relative) recorded in EVIDENCE_LOG.md |
| K4 | No automated CI is configured on GitHub for this repository. | Medium | RESOLVED | GitHub Actions CI: build, bench, UCI, perft, ASan/UBSan |
| K5 | The Codex desktop app's "Tritium" project points to an empty clone (`Documents\GitHub\Tritium`), separate from this working copy (`Documents\Tritium`). | Low | OPEN | Reconcile after Phase 1 |

Items here are tracked in GitHub Issues once CI/tooling exists; until then this
file is the source of truth.

| K6 | M6 response probabilities are less calibrated than the uniform prior on real samples (ECE 0.0336 vs 0.0206 on the 1000-game sample). alpha / temperature sweeps do not close the gap. | Medium | OPEN | Calibration split + more data |
| K7 | M2 and M9 are IN DEVELOPMENT pending re-audit after the audit #49 fixes. | Medium | OPEN | ChatGPT re-audit |
| K8 | LLM training techniques: 45 methods all NOT STARTED; no training pipeline (M17) yet. | Info | OPEN | Co-work with ChatGPT after 01:03 NZDT |