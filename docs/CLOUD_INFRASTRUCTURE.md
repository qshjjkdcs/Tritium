# Cloud-first central infrastructure (M12)

Status: **IN DEVELOPMENT** — local, provider-agnostic prototype (`tools/cloud.mjs`).

## Target design

Managed database + object store + coordinator; offline-capable queues;
hard spend caps; no paid resource is provisioned until the owner decides.

## v1 implemented (local, file-backed, works offline)

- **`ObjectStore`** — content-addressed JSON blob store: `put(value)` returns
  a sha256 key; `get(key)`, `list()`. Same content → same key.
- **`SpendCap`** — USD ledger with a hard cap: `charge(amount, note)` is
  refused (`allowed: false`) once the cap would be exceeded; ledger persisted
  to disk and reloaded on restart; invalid/negative amounts refused.
- **`OfflineQueue`** — persisted wrapper around the volunteer coordinator:
  task submit / lease / submitResult survive process restarts
  (state JSON written after every mutation).

Tests: `tests/cloud.test.mjs` (3 groups).

## Limits

Local file backend only; no network sync, no cloud credentials, no billing
integration — the spend cap is a ledger, not a provider-enforced limit.
Next: managed DB/object-store adapter, coordinator API, budget alerts.
