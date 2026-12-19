# Tritium

Welcome to the Tritium project.

## Repository workflow

This repository uses a branch-based workflow to keep `main` stable and protected.

| Branch | Purpose |
| --- | --- |
| `main` | Stable, reviewed code only. Experimental or unreviewed changes must not be pushed here directly. |
| `develop` | Main development branch; routine completed work is committed and pushed here. |
| `feature/<name>` | Separate branch for each major feature. |
| `experiment/<name>` | Separate branch for experiments; never merged into `main` without review. |

## Synchronisation rules

- Stage and commit only completed, working changes.
- Never commit credentials, API keys, or other secrets (see `.gitignore`).
- Check remote changes before pushing; resolve conflicts with merges, not rewrites.
- Never force-push or delete remote branches without explicit approval.
