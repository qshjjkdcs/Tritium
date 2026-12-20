# Tritium

<p align="center"><img src="assets/icons/tritium-dark-card.png" width="120" alt="Tritium icon"></p>

## Builds

Windows desktop builds (Tritium.exe, Deuterium.exe, sizes, SHA-256 checksums, all versions): see [BUILDS.md](BUILDS.md). The current release is [v0.1.35](https://github.com/qshjjkdcs/Tritium/releases/tag/v0.1.35).

Tritium is an advanced, adaptive, continuously improving chess engine and
research ecosystem. It is being built on top of the
[Obsidian](https://github.com/gab8192/Obsidian) chess engine (a strong C++17
UCI engine with NNUE evaluation), which is inherited as the conventional
playing baseline.

The defining objective is **adaptive opponent intelligence** — understanding
human and engine opponents, discovering weaknesses, predicting decisions and
adapting play — while preserving a strong, tactically safe conventional engine.
The long-term ambition (not a guaranteed outcome) is to challenge Stockfish.

## Status

- Milestones M0-M23 each have a foundation: M0-M1 complete, most others in development or functional prototype. See docs/IMPLEMENTATION_ROADMAP.md and docs/MILESTONE_FOUNDATION.md.
- Repository is **private** unless the owner authorises public release.

## Optional training plugin

[Deuterium](plugins/deuterium/README.md) reviews completed games with a local
Tritium executable and generates offline practice boards. Its learner profiles
are opt-in and separate from competitive play.

## Documentation

- docs/IMPLEMENTATION_ROADMAP.md - milestone table
- docs/MILESTONE_FOUNDATION.md - status / next step per milestone
- docs/DEVELOPMENT_FINDINGS.md, docs/FINDINGS_BULLETS.md, docs/FINDINGS_PLAIN_ENGLISH.md - findings
- docs/EVIDENCE_LOG.md - matches, holdout numbers, gates`n- docs/VALIDATION_MATRIX.md - per-milestone validation evidence`n- docs/NIGHT_REPORT.md - digest of the autonomous night stretch
- docs/CLOUD_INFRASTRUCTURE.md, docs/VOLUNTEER_RESEARCH.md, docs/SITE_OPERATIONS.md, docs/HUMANLIKE_MODE.md`n- baseline200/README.md - Tritium 200 weak comparison baseline (random-legal UCI engine)

## Repository workflow

| Branch | Purpose |
| --- | --- |
| `main` | Protected integration branch. Stable, reviewed code only; never push directly. |
| `develop` | Current integration branch for reviewed work. |
| `feature/<name>` | Scoped feature work. |
| `experiment/<name>` | Isolated experiments; never merged into `main` without review. |
| `fix/<name>` | Scoped bug fixes. |

Rules: never push to `main`; never force-push or delete remote branches without
owner approval; never commit credentials, keys or secrets; open a pull request
for every change; keep every claim linked to evidence.

## Living documents

- [docs/MASTER_ARCHITECTURE.md](docs/MASTER_ARCHITECTURE.md) — approved architecture, component ownership and invariants.
- [docs/COMPONENT_INTERFACES.md](docs/COMPONENT_INTERFACES.md) — versioned interfaces, schemas and compatibility policy.
- [docs/IMPLEMENTATION_ROADMAP.md](docs/IMPLEMENTATION_ROADMAP.md) — ordered milestones, dependencies, acceptance criteria, risks.
- [docs/AGENT_ASSIGNMENTS.md](docs/AGENT_ASSIGNMENTS.md) — current work ownership and review requirements.
- [docs/AGENT_COMMUNICATION.md](docs/AGENT_COMMUNICATION.md) — the DeepSeek–Astra communication and escalation method.
- [docs/TRAINING_METHODS_REGISTER.md](docs/TRAINING_METHODS_REGISTER.md) — status register of all 45 LLM-inspired training techniques.
- [docs/TRITIUM_IDENTITY_AND_UPSTREAM_PROVENANCE.md](docs/TRITIUM_IDENTITY_AND_UPSTREAM_PROVENANCE.md) — naming, licensing and upstream provenance.
- [docs/EVALUATOR_ARCHITECTURE.md](docs/EVALUATOR_ARCHITECTURE.md) — the NNUE evaluator and modular evaluator contracts.
- [docs/TEACHER_ENGINES.md](docs/TEACHER_ENGINES.md) — external teacher-engine registry and requirements.
- [docs/CHESS_CORE_CORRECTNESS_TEST_PLAN.md](docs/CHESS_CORE_CORRECTNESS_TEST_PLAN.md) — correctness gates for the chess core.
- [docs/FAIR_PLAY_AND_DATA_GOVERNANCE.md](docs/FAIR_PLAY_AND_DATA_GOVERNANCE.md) — fair-play boundaries and data governance.
- [docs/TABLEBASE_INTEGRATION_DECISION.md](docs/TABLEBASE_INTEGRATION_DECISION.md) — endgame tablebase decision.
- [docs/LIVE_LATENCY_AND_RESOURCE_BUDGETS.md](docs/LIVE_LATENCY_AND_RESOURCE_BUDGETS.md) — live/background latency and resource budgets.
- [docs/DATASET_SPECIFICATION.md](docs/DATASET_SPECIFICATION.md) — data domains, schemas and provenance.
- [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md) — unresolved technical risks.
- [docs/ESCALATIONS.md](docs/ESCALATIONS.md) — formal DeepSeek→Astra escalation packets.
- [docs/CHANGELOG.md](docs/CHANGELOG.md) — release history.
- [DECISIONS/](DECISIONS/) — architecture decision records (ADRs).
- docs/TRAINING_ACCELERATION_PROMPT.md - owner-provided training acceleration prompt (issue #57)
- docs/TRAINING_ACCELERATION_PLAN.md - training acceleration status/plan, baselines
- docs/CHATGPT_COWORK_BRIEF.md - brief for the 01:03 ChatGPT co-work
