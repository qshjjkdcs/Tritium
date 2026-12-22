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

### Still missing for a fully automatic project-wide contribution

- A non-maintainer without GitHub write credentials cannot publish to the
  `fusion-sync` prerelease. A contributor currently needs write access or a
  maintainer to publish.
- The official release default `net89perm.bin` is still a maintainer-selected
  artifact; a validated shared champion does not automatically become the default
  for fresh installs.
- A repository-level bot/workflow to accept submissions via issue/PR, validate
  them in CI, adopt a champion, and rebuild `net89perm.bin` is not implemented in
  this session.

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
