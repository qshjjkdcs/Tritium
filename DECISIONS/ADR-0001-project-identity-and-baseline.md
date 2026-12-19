# ADR-0001 — Project identity and upstream baseline

- **Status:** Proposed (awaiting Astra review)
- **Date:** 2026-12-19

## Context

The master prompt requires a strong conventional NNUE baseline, inherits the
Obsidian engine as the starting codebase, names the project "Tritium", and
forbids relabelling upstream work.

## Decision

1. The project and engine are named **Tritium**.
2. The conventional baseline is **Obsidian v16.0** (GPL-3.0), tag `v16.0`,
   commit `2838ce52c1a3f997cb1175b360cd8c6b2ae6791c`, with NNUE network
   `net87perm.bin` and bundled MIT-licensed Fathom (Syzygy).
3. Obsidian is imported as the initial conventional core; upstream licence and
   attribution are preserved; Tritium changes are kept separate and
   distinguishable from upstream updates.

## Consequences

- Inherited code remains GPL-3.0; the repository must not redistribute or
  relicense upstream code incorrectly.
- Tritium-specific subsystems (opponent intelligence, training, autonomous
  development, cloud) are new work built around the preserved core.
- A clean upstream reference checkout is kept for diffing and reconciliation.

## Alternatives considered

- Reimplement the engine from scratch: rejected — slower, higher risk, no
  reason to discard a validated strong baseline.
- Rename the fork to "Obsidian": rejected — prohibited by the prompt and
  upstream identity rules.

