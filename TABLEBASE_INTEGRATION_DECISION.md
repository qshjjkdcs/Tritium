# Tablebase Integration Decision

Status: `DECIDED` · Owner: DeepSeek · Review: Astra

## Decision

Inherit the bundled Fathom Syzygy probe (MIT) from the Obsidian v16.0 baseline
as an optional endgame tablebase capability. Keep it optional and off by
default (empty `SyzygyPath`); probing falls back to normal search when files
are missing or corrupt.

## Rationale

The baseline already ships a working, MIT-licensed probe (`src/fathom`) and a
`SyzygyPath` UCI option. Retaining it preserves the baseline's endgame
behaviour at no extra licensing cost. Larger coverage is not assumed worth its
storage/operational cost and is benchmarked separately before any recommendation.

## Consequences

- Preserve Fathom attribution and MIT licence.
- Keep the probe out of the search hot path; enforce `rule50` and
  cursed-win/blessed-loss semantics; document supported piece counts, cache
  strategy and failure behaviour in the code once imported.

