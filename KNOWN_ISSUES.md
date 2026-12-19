# Known Issues

Status: `CURRENT` · Owner: DeepSeek

| # | Issue | Severity | Status | Next review / trigger |
| --- | --- | --- | --- | --- |
| K1 | No local C++17 toolchain (`g++`, `make`/`cmake`) is installed, so the baseline cannot be built yet. | High (blocks Phase 1 build) | OPEN | Resolve before Phase 1; non-paid install only, or owner approval for anything paid |
| K2 | Obsidian v16.0 source not yet imported into this repository. | Info | OPEN (planned Phase 1) | After M0 approval |
| K3 | No benchmark/tactical harness exists yet; baseline Elo/NPS unknown. | High (blocks evidence gates) | OPEN | Establish in Phase 1 |
| K4 | No automated CI is configured on GitHub for this repository. | Medium | OPEN | Before first PR merge |
| K5 | The Codex desktop app's "Tritium" project points to an empty clone (`Documents\GitHub\Tritium`), separate from this working copy (`Documents\Tritium`). | Low | OPEN | Reconcile after Phase 1 |

Items here are tracked in GitHub Issues once CI/tooling exists; until then this
file is the source of truth.

