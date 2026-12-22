# Fusion shared contribution and compute reallocation — 2026-12-22

## Shared contribution path (current implementation)

`tools/fusion_sync.mjs` already implements the safe shared-champion transport:

- remote tag `fusion-sync` (prerelease) has per-pipeline namespaces
  `tritium-nnue-*`, `deuterium-*`, `xenon-*` and `manifest-<pipeline>.json`;
- `push` (needs a GitHub write token) only publishes a Tritium champion when the
  local registry shows `kind=candidate`, `validationSummary.accepted=true`,
  `previousChampion=parentId`, and the remote manifest's sha equals the parent sha;
- blobs are immutable (sha in filename), read back and SHA-verified before the
  manifest pointer is replaced; concurrent winner manifests are never deleted;
- any client can `pull` anonymously, manifest/SHA verified; incoming candidates
  are validated by the normal gate before promotion;
- no personal data is uploaded — only model artifacts/manifests.

`fusion_sync_regression` passed before and after the v0.1.83 release with the actual
release executable.

### Automatic adoption of a shared champion into the default net (implemented)

- `tools/fusion_adopt_champion.mjs` reads `manifest-tritium.json` from the public
  `fusion-sync` release, validates schema/pipeline/tag/asset name/SHA/size,
  downloads and SHA-verifies the champion, and (with `--write`) atomically
  replaces `net89perm.bin` only when it differs.
- `.github/workflows/fusion-adopt-champion.yml` runs this daily and on manual
  dispatch. If the default changes it commits `net89perm.bin` to the repository,
  so the next build has the validated shared champion as its default.
- Live check on 2026-12-22: shared Tritium `b7aba5233904` equals `net89perm.bin`;
  the script reports "up to date".

### Non-writer submission path (implemented and smoke-tested on GitHub Actions)

- `.github/ISSUE_TEMPLATE/fusion-champion-submission.yml` + issue title
  `[Fusion champion]`: contributor posts the candidate HTTPS GitHub URL and its
  SHA-256.
- `.github/workflows/fusion-champion-submission.yml` builds Linux Tritium, then
  `tools/fusion_submit_champion.mjs` downloads/SHA-checks the candidate, runs the
  unchanged 32-game gate against `net89perm.bin`, and publishes an accepted
  champion to `fusion-sync`; it comments the result on the issue.
- Smoke-tested on GitHub Actions (issue #102, run 50952327138): the workflow
  successfully downloaded the published Windows Tritium exe, materialized the
  shared champion as base net, ran validation and commented
  "rejected · identical-to-champion". The workflow is registered on the default
  branch and explicitly checks out develop code.

### Still missing for a fully automatic project-wide contribution

- The issue workflow ran successfully on GitHub Actions for the identical-champion
  rejection path; a positive candidate submission has not yet occurred.
- The adoption workflow commits `net89perm.bin` to the repository default; a new
  public release still needs to be built/published to give download users the new
  net (the workflow does not bump version or publish releases).

## Compute reallocation (verified)

- Targets are persisted to `fusion-train-targets.txt` and passed as `--targets` to
  the worker. Removing Tritium turns off its self-play lanes and GPU cycle; with
  only Deuterium selected the short worker run showed Tritium lanes 0, Xenon
  `not-configured`, Deuterium completed.
- When only Tritium is selected, the CPU controller's capacity rises to 32 lanes
  (up to the existing limit) so freed CPU is reclaimed. A Tritium-only short run
  requested 27 lanes under `limit=32`; the usual all-target runs requested ~14–17.
- If only Deuterium/Xenon are selected there is no ongoing lane-based workload to
  absorb the freed CPU: their GBDT/policy jobs are one-shot and cached. This is a
  real limitation, not a leak.

## GPU conclusion

Under owner decision 1A, GPU utilization is best-effort and training quality takes
priority. Pilots were not adopted: label-limit 4096 gave GPU avg 7.38% (worse);
epochs 1200 raised GPU avg to 31.76% but lengthened cycle to 263.6 s and the
candidate was rejected. Defaults remain 300 epochs / 1024 labels. Training-strength
experiments are now paused by the owner; no candidate has passed the validation
gate and the Tritium champion remains base b7aba5233904.
