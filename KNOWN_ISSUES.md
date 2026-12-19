# Known Issues

Status: `CURRENT` · Owner: DeepSeek

| # | Issue | Severity | Status | Next review / trigger |
| --- | --- | --- | --- | --- |
| K1 | No local C++17 toolchain (`g++`, `make`/`cmake`) is installed. | High | RESOLVED | WinLibs MinGW-w64 16.2.0 installed (user scope); engine builds and runs locally |
| K2 | Obsidian v16.0 source not yet imported into this repository. | Info | RESOLVED | Imported on `develop` |
| K3 | No benchmark/tactical harness exists yet; baseline Elo/NPS unknown. | Medium | OPEN | `bench` command + CI exist; a formal Elo baseline vs a fixed reference is still pending (Phase 2) |
| K4 | No automated CI is configured on GitHub for this repository. | Medium | RESOLVED | GitHub Actions CI: build, bench, UCI, perft, ASan/UBSan |
| K5 | The Codex desktop app's "Tritium" project points to an empty clone (`Documents\GitHub\Tritium`), separate from this working copy (`Documents\Tritium`). | Low | OPEN | Reconcile after Phase 1 |

Items here are tracked in GitHub Issues once CI/tooling exists; until then this
file is the source of truth.
