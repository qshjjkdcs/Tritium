# Fusion Mobile reference backend / protocol state (2026-12-23)

Status: **reference implementation only — not deployed**. Tested locally on Windows Node.

## Run tests

```
node --test tests\fusion_mobile_protocol.test.mjs tests\fusion_mobile_coordinator.test.mjs ^
  tests\fusion_mobile_store.test.mjs tests\fusion_mobile_api.test.mjs ^
  tests\fusion_mobile_signing.test.mjs tests\fusion_mobile_session.test.mjs ^
  tests\fusion_mobile_policy.test.mjs
```

Latest local result: **26 tests, 0 failures**.

## Implemented

- `tools/fusion_mobile_protocol.mjs` — shapes/limits for registration, task lease,
  result and data-only selfplay/position-eval/engine-match work definitions.
- `tools/fusion_mobile_coordinator.mjs` — in-memory reference registration/lease/result.
- `tools/fusion_mobile_store.mjs` — durable file-backed coordinator:
  - `state.json` worker/task/lease state persisted atomically; bearer tokens stored
    only as SHA-256 hashes,
  - content-addressed result objects in `objects/<sha256>`,
  - result SHA-256/size integrity check before accepting bytes,
  - lease expiry reclamation and fresh-nonce reissue (attempt counter),
  - accepted/rejected result-review lifecycle persisted.
- `tools/fusion_mobile_signing.mjs` — canonical JSON + Ed25519 task-manifest signing/
  verification; tampering a field invalidates the signature. Durable coordinator can
  sign leases with a configured private key; HTTP tests verify the received lease.
- `tools/fusion_mobile_api.mjs` — localhost HTTP reference API:
  - `GET /health`
  - `POST /api/fusion/v1/workers/register`
  - bearer `GET /api/fusion/v1/tasks/next`
  - bearer `POST /api/fusion/v1/tasks/:taskId/result` taking JSON
    `{result, resultBytesBase64}` and checking result object integrity
  - per-worker in-memory rate limit → 429 + Retry-After.
- `tools/fusion_mobile_session.mjs` — pure BackgroundTasks session reducer:
  idle → scheduled → running → paused/completed/failed/cancelled, with checkpoint
  effects on OS expiration/user pause and explicit reset.

## Not production / still missing

- No TLS, real identity/OAuth, key rotation, persistent quotas or admin auth.
- No deployed server/database; no real external task/result transport.
- No background URLSession/resumable upload, content-download cache, or package sizes.
- Server-side result validation/redundancy/anomaly checks beyond SHA/lease matching
  and the recorded review decision are not implemented.
- Swift coordinator client is implemented and Simulator-tested (register, lease,
  submit); manual `Run one coordinator task` and BackgroundTasks coordinator path
  call it only after explicit network consent + a coordinator URL. A local demo
  path needs no network.
- No deployed production TLS coordinator/database, Keychain-backed credentials,
  background URLSession, or actual dataset ingestion into training.
- No physical-device thermal/battery/background validation or App Store submission.
- Latest verified iOS Simulator state: **29 tests, 0 failures** (run 51234316453).

## Next backend steps

1. Add an authenticated admin enqueue/review path and queue metrics, then wire signing
   public key pinning into the mobile client.
2. Add result validation/redundancy/quarantine beyond integrity.
3. Deploy a minimal TLS/server with durable database/object storage; keep the reference
   implementation as tests/spec.
4. Resume macOS CI runner; verify AppModel + new Swift tests; add BackgroundTasks wrapper
   around the session reducer and device tests.
