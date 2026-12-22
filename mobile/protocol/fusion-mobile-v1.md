# Fusion Mobile worker protocol v1 (DRAFT — 2026-12-22)

Status: design contract for Milestone 4; **no server is deployed**. Existing Desktop
sync (`fusion-sync` GitHub release, manifests v1) remains the model-artifact transport.
Mobile must not call it directly for tasks; this protocol adds the missing queue /
registration / verifiable result layer. Last server/client compatibility is pinned by
the `schema` strings below.

Base URL: `https://<fusion-api-host>/api/fusion/v1` (TLS 1.2+, HSTS).
Encoding: UTF-8 JSON for metadata; binary result/package bytes via content-addressed
HTTPS object URLs. All token/private key material lives in iOS Keychain.

## 1. Register worker

`POST /workers/register`

```json
{
  "schema": "fusion.mobile.worker.v1",
  "deviceKey": "base64url Ed25519 public key generated on device",
  "appVersion": "0.1.0",
  "platform": "ios",
  "device": {"model": "iPhone XS", "chip": "A12", "memoryBytes": 4294967296, "OS": "iOS 18"},
  "capabilities": ["selfplay", "position-eval", "engine-match", "search-test"],
  "profiles": ["eco", "balanced", "custom"],
  "consent": {"compute": true, "network": true, "diagnostics": false},
  "benchmarks": [{"backend": "cpu", "positionsPerSec": 0, "measuredAt": "..."}]
}
```

Response: `{workerId, workerToken, expiresAt}`. `workerToken` is a short-lived
bearer token; the device never sends user identifiers or contacts. Registration does
not grant permission to run arbitrary code — the client only executes task kinds it
compiled in and supports.

## 2. Request a task (lease)

`GET /tasks/next?workerId=...&capabilities=selfplay,position-eval`

Server returns 204 (no work/backpressure) or a signed task manifest. Signature:
Ed25519 over the canonical JSON (RFC 8785 JCS) of the manifest with `signature`
removed, using a pinned server public key. `signature` is base64url.

```json
{
  "schema": "fusion.mobile.task.v1",
  "taskId": "018f...uuid",
  "kind": "selfplay",
  "protocolVersion": "fusion-mobile-v1",
  "model": {"sha256": "64-hex", "url": "https://.../tritium-nnue-<sha16>.bin", "bytes": 30905920},
  "payload": {"url": "https://.../task-package-<sha256>.json", "sha256": "64-hex", "bytes": 12345},
  "leaseId": "random single-use id",
  "nonce": "random single-use value",
  "issuedAt": "2026-12-22T00:00:00Z",
  "expiresAt": "2026-12-22T01:00:00Z",
  "limits": {"maxPositions": 200, "maxSeconds": 180, "maxMemoryBytes": 536870912},
  "signature": "base64url"
}
```

Only compiled-in task handlers are allowed: `selfplay`, `position-eval`,
`engine-match`, `search-test`, `opening-analysis`, `tactical-analysis`.
Unsupported task kinds are refused. No task may carry executable code, scripts,
URLs to executables, shell commands or dynamic libraries. `payload` is data only
(FEN/position lists, work definitions, parameters) and must match its sha256/bytes.
The worker uses bounded local checkpoints; the lease is single-use and expires.

## 3. Return a result

1) Upload result bytes to the URL provided by the server/task response using a
   resumable background URLSession; the URL is returned only after worker auth.
2) `POST /tasks/{taskId}/result` with:

```json
{
  "schema": "fusion.mobile.result.v1",
  "taskId": "018f...uuid", "leaseId": "random single-use id",
  "workerId": "worker...", "nonce": "same nonce from task",
  "status": "ok", "resultSha256": "64-hex", "resultBytes": 4567,
  "startedAt": "...", "finishedAt": "...",
  "metrics": {"positions": 200, "seconds": 22.5, "backend": "cpu", "deviceProfile": "iPhoneXS-A12-Eco"},
  "appVersion": "0.1.0"
}
```

`status` ∈ `ok|failed|cancelled|expired`. For failures include a short `error` code
and no result object. Server checks: token/worker match, single-use lease/nonce not
replayed, task id/lease match, SHA-256 and size of result, duplicate handling, rate
limits. Results are **untrusted** until randomization/redundancy/validation checks;
the server/curator decides acceptance. Mobile never directly modifies the production
net or global dataset.

## 4. Storage / trust boundary

- Server writes accepted result objects to an immutable content-addressed object store
  (SHA-256 path); metadata DB records task, generator app/build/device profile, model
  lineage, validation verdict, timestamps and retention class.
- Accepted training rows may be aggregated into compact canonical dataset shards;
  raw uploads are short-retention unless accepted. Rejected/duplicate/poisoned
  artifacts recorded for audit with hash only. Submission size quotas/backpressure.
- Existing `fusion-sync` remains the published model distribution channel. A newly
  accepted Tritium champion requires normal gate + sync + release adoption; 0
  candidates accepted so far and no production net change from mobile data.

## 5. Security / privacy / App Store invariants

- No hidden background computation: tasks only run under an in-app explicit
  volunteer consent and official iOS scheduling.
- No user tracking or contacts; no location; no ad SDK; privacy policy + manifest.
- Never execute downloaded code; treat every manifest/result as hostile input.
- Enforce per-task position/time/memory/network limits; respect Low Power Mode,
  thermal/battery/memory pressure, Wi-Fi-only default, cellular disabled by default.
- Send operator contact/version in About/Privacy; user can pause/delete at any time.
