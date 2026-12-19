# Tritium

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

- Milestones M0-M23 each have a foundation: M0-M1 complete, most others in development or functional prototype. See IMPLEMENTATION_ROADMAP.md and MILESTONE_FOUNDATION.md.
- Repository is **private** unless the owner authorises public release.

## Documentation

- IMPLEMENTATION_ROADMAP.md - milestone table
- MILESTONE_FOUNDATION.md - status / next step per milestone
- DEVELOPMENT_FINDINGS.md, FINDINGS_BULLETS.md, FINDINGS_PLAIN_ENGLISH.md - findings
- EVIDENCE_LOG.md - matches, holdout numbers, gates`n- VALIDATION_MATRIX.md - per-milestone validation evidence`n- NIGHT_REPORT.md - digest of the autonomous night stretch
- CLOUD_INFRASTRUCTURE.md, VOLUNTEER_RESEARCH.md, SITE_OPERATIONS.md, HUMANLIKE_MODE.md`n- baseline200/README.md - Tritium 200 weak comparison baseline (random-legal UCI engine)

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

- [MASTER_ARCHITECTURE.md](MASTER_ARCHITECTURE.md) — approved architecture, component ownership and invariants.
- [COMPONENT_INTERFACES.md](COMPONENT_INTERFACES.md) — versioned interfaces, schemas and compatibility policy.
- [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md) — ordered milestones, dependencies, acceptance criteria, risks.
- [AGENT_ASSIGNMENTS.md](AGENT_ASSIGNMENTS.md) — current work ownership and review requirements.
- [AGENT_COMMUNICATION.md](AGENT_COMMUNICATION.md) — the DeepSeek–Astra communication and escalation method.
- [TRAINING_METHODS_REGISTER.md](TRAINING_METHODS_REGISTER.md) — status register of all 45 LLM-inspired training techniques.
- [TRITIUM_IDENTITY_AND_UPSTREAM_PROVENANCE.md](TRITIUM_IDENTITY_AND_UPSTREAM_PROVENANCE.md) — naming, licensing and upstream provenance.
- [EVALUATOR_ARCHITECTURE.md](EVALUATOR_ARCHITECTURE.md) — the NNUE evaluator and modular evaluator contracts.
- [TEACHER_ENGINES.md](TEACHER_ENGINES.md) — external teacher-engine registry and requirements.
- [CHESS_CORE_CORRECTNESS_TEST_PLAN.md](CHESS_CORE_CORRECTNESS_TEST_PLAN.md) — correctness gates for the chess core.
- [FAIR_PLAY_AND_DATA_GOVERNANCE.md](FAIR_PLAY_AND_DATA_GOVERNANCE.md) — fair-play boundaries and data governance.
- [TABLEBASE_INTEGRATION_DECISION.md](TABLEBASE_INTEGRATION_DECISION.md) — endgame tablebase decision.
- [LIVE_LATENCY_AND_RESOURCE_BUDGETS.md](LIVE_LATENCY_AND_RESOURCE_BUDGETS.md) — live/background latency and resource budgets.
- [DATASET_SPECIFICATION.md](DATASET_SPECIFICATION.md) — data domains, schemas and provenance.
- [KNOWN_ISSUES.md](KNOWN_ISSUES.md) — unresolved technical risks.
- [ESCALATIONS.md](ESCALATIONS.md) — formal DeepSeek→Astra escalation packets.
- [CHANGELOG.md](CHANGELOG.md) — release history.
- [DECISIONS/](DECISIONS/) — architecture decision records (ADRs).
- TRAINING_ACCELERATION_PROMPT.md - owner-provided training acceleration prompt (issue #57)
- TRAINING_ACCELERATION_PLAN.md - training acceleration status/plan, baselines
- CHATGPT_COWORK_BRIEF.md - brief for the 01:03 ChatGPT co-work
