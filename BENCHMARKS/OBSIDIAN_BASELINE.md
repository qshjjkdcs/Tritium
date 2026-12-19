# Frozen Obsidian 16.0 comparison baseline (owner direction, 2026-12-20)

**Owner direction:** preserve Obsidian 16.0 as a **frozen comparison baseline** and
independently improve every major subsystem. Ultimately, Tritium must demonstrate
its own **measurable playing-strength gains through controlled testing**.

## Baseline

- Upstream: `github.com/gab8192/Obsidian` (Tritium is built on it — see README).
- Reference rating: CCRL lists **Obsidian 16.0 at 3604 on one CPU** (proxy only;
  keep rating-list and time-control context separate).
- Status: to be frozen by hash. ChatGPT (owner-directed) built Obsidian 16.0 and
  current Tritium with the same compiler and network and is comparing moves/scores/
  node counts/speed on 100 positions.
- Freeze record (to fill): commit, network file SHA-256, compiler/flags, binary SHA-256.

## Rules

- Do not change the Obsidian 16.0 baseline binaries or network; treat them as
  read-only reference artefacts.
- Independent improvements to Tritium subsystems must be measured against the
  frozen baseline (controlled, pre-registered, paired openings / colour reversal,
  pair-bootstrap intervals as in BENCHMARKS/PAIRED_ELO.md).
- No Elo/strength claim without the controlled test; a single proxy comparison
  or a pilot is not a strength claim.
