# Dataset Specification

Status: `DRAFT (Phase 0)` · Owner: DeepSeek · Review: Astra

## 1. Data domains (separate access control)

- Private opponent data (encrypted, local-first, consent-gated).
- Consented / anonymised human research.
- Public and licensed grandmaster corpus.
- Engine research corpus (identity, version, network, options, hardware, time
  control, position suite).
- Synthetic / self-play corpus (generator version, seeds, policy, adjudication).
- Benchmark / holdout corpus (immutable, never used for training or tuning).

## 2. Manifest and validation

Each dataset version has a signed manifest: id, schema version, source/licence,
acquisition time, consent status, per-shard digest, transformations,
deduplication method, legal-move validation result, analysis engine/depth,
quality status, retention rules, parent versions. Never overwrite a released
dataset/label/benchmark; create a new version.

Before a record enters training: schema validation, legal move replay,
duplicate/near-duplicate detection, source/rights checks, metadata checks,
outlier/corruption checks, quarantine of uncertain records. Split
train/validation/test by player/engine identity, event, time period and
position family.

## 3. Status

**NOT STARTED.** Format (initial suggestion: content-addressed object storage +
transactional catalogue + local caches) is decided at the cloud-infrastructure
milestone; no provider commitment is made here.

