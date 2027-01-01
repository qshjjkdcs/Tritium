# Deuterium — review output identity and model-bound analysis cache (2027-01-01)

Status: first follow-up slice after draft PR #114 / #108 review, on a fresh
branch based on PR #114 head `6cf267c`. It closes two review findings recorded
in Astra's 2027-01-01 review: (1) personalized capture-review output could
overwrite an earlier unpersonalized report at the same `reviewId`; (2)
persistent analysis-cache reuse ignored unconfirmed effective model changes
(such as a sibling `fusion-runs/nnue/active.bin`). No Tritium engine search or
Fusion source changed.

## What landed

Under `plugins/deuterium`:

- `analysis.mjs` — `engineIdentity()` now includes `modelSha256` and
  `configSha256` when the engine exposes valid 64-hex digests. The real UCI
  `connect()` does not yet expose a runtime-confirmed effective network digest,
  so it intentionally omits `modelSha256` (fail closed).
- `analysis-cache.mjs` —
  - added `hasConfirmedModelIdentity(engine)` (requires valid `modelSha256`) and
    `analysisCacheMode(engine, cacheRoot)` returning `shared-local`,
    `disabled-unverified-model` or `disabled`;
  - `searchWithAnalysisCache` bypasses persistent read/write when model identity
    is unconfirmed and re-queries the engine each time, returning a normal
    analysis record without writing cache files;
  - `readCachedAnalysis` returns `null` for unconfirmed model identity;
    `writeCachedAnalysis` refuses unconfirmed identities;
  - confirmed `modelSha256` values produce distinct fingerprints/cache paths, so
    a model change cannot reuse an earlier model's cached lines.
- `coach.mjs` — exported deterministic `gameDigest(moves, side)` shared with
  capture review so profile history excludes the current game exactly as
  analysis does.
- `capture-review.mjs` —
  - computes `personalization` from the profile history actually used by
    analysis (current game excluded): `{ mode: 'none' | 'profile-history',
    historyGames, historySha256 }`, with canonical sorted evidence keys and no
    profile alias;
  - includes `personalization` in the deterministic `reviewId` fingerprint, so
    unpersonalized and personalized outputs (and changed history) get separate
    JSON/HTML files and prior versions are preserved;
  - records `analysis.personalization` and model-aware `analysis.cache` in the
    stored review; file names remain `review-<reviewer>-<reviewId>.json/html`
    (16-hex hash only, no private alias).
- `interface.mjs` / `interface.js` — captured review summaries expose
  `personalization`; the UI labels each review as personalized with prior game
  count or unpersonalized.
- Tests — added/updated bounded synthetic tests:
  - unconfirmed model identity bypasses persistent cache (two identical searches
    call the engine twice, nothing written, `readCachedAnalysis` null,
    `writeCachedAnalysis` refused);
  - confirmed model hashes produce distinct fingerprints/paths; same-model
    cache reuse still works; model A's cached 43 cp is not returned for model B
    (fresh 0 cp);
  - compiled Tritium integration test: real `connect()` exposes no
    `modelSha256`, two depth-2 searches make two engine calls with no cache
    files (skipped when `TRITIUM` is unset);
  - personalized vs unpersonalized capture reviews produce different
    `reviewId`/paths, base JSON/HTML stay byte-identical, personalized report
    contains the prior-history influence, same history reuses cache/review
    identity, changed history produces another file while preserving prior
    ones; filenames match the hash-only pattern and never contain aliases;
  - capture review with unconfirmed model identity reports
    `analysis.cache: "disabled-unverified-model"` and re-queries both times with
    no cache directory created.
  - existing capture-review/cache tests use synthetic engines with confirmed
    `modelSha256` where cache reuse is intended.

## Validation performed

- `plugins/deuterium`, Node v24.15.0, Windows:
  - `node --test test.mjs` (TRITIUM unset) → **66 tests: 62 passed, 0 failed,
    4 engine-dependent skips** (3 pre-existing + the new compiled-cache bypass test).
  - With `TRITIUM` set to the existing compiled `Tritium.exe` from the PR #108
    worktree (no rebuild) → **66 tests: 66 passed, 0 failed, 0 skipped**
    (includes the compiled-engine persistent-cache bypass test).
- No real capture, real screen data, engine build, training run or Fusion worker
  was used; tests use synthetic fixtures, fake engines and one bounded depth-2
  real-engine cache bypass check. No engine/Fusion source changed; main
  checkout untouched.

## Honest limits

- Persistent analysis cache is now disabled for the current real `connect()`
  path because the engine does not expose a runtime-confirmed effective network
  hash. Re-enabling cache reuse for real engines requires the engine to expose a
  confirmed loaded-model/configuration identity (or Deuterium to verify it
  before/after search); the `modelSha256`/`configSha256` contract is ready for
  that.
- Personalization identity binds to the ordered prior profile history content
  used by analysis. Re-running with the same history reuses the same review
  file (and updates it on repeat); changed history or unpersonalized runs get
  separate files and preserve earlier outputs. This is not yet a historical
  review browser or diff UI.
- Review `reviewId` hashing includes private history digests; the identifier is
  a hash, not the alias or evidence, but treat review JSON/HTML as private local
  files as before.
- No real-platform capture accuracy or coaching-quality/strength claim is made.

## Next actions

1. Engine side: expose a confirmed loaded NNUE model/config digest over UCI so
   Deuterium can bind persistent caches to actual runtime identity and safely
   re-enable cache reuse for real engines.
2. Extend the interface with review history selection/diffing (show
   unpersonalized vs personalized reports and active model identity).
3. Continue Deuterium follow-ups: complete Game Review UI (evaluation graph,
   accuracy with uncertainty, openings, variation exploration, explanations),
   real-theme recognition calibration on licensed screenshots, and completion
   evidence for resignation/timeout/draw (keep locked until proven).
