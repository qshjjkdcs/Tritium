# Fusion sync end-to-end test — 2026-12-21 (single machine, two directories)

Goal: device A training output -> automatic upload -> device B fetch -> validation gate -> promotion
-> engine loads net. Only one physical machine was available; device A/B are separate state dirs.

1. Device A: copied `fusion-runs/nnue/artifacts/cand-0011.bin` to `remote-test-A/nnue/active.bin`
   (sha 1ad0bf671e3b18c1…). `node tools/fusion_sync.mjs push --state-dir remote-test-A/nnue --pipeline tritium`
   uploaded `tritium-nnue-1ad0bf671e3b18c1.bin` + `manifest-tritium.json` to the `fusion-sync` prerelease.
2. Device B: fresh dir; ran
   `node tools/fusion_worker.mjs --minutes 0.12 --cpu 50 --lanes 2 --engine Tritium.exe --dir remote-test-B/fusion-runs --status remote-test-B/fusion-status.json`.
   It auto-pulled the remote Tritium manifest/candidate and ran the local validation gate.
   `sync.lastRemoteValidation`: code 0, 8 games (game 1 draw, game 2 champion win, game 3 champion win, game 4 draw, game 5 draw, …).
3. Registry: remote candidate registered as `cand-0001`; gate decided **rejected**
   (`lower-bound-not-above-zero`, score 0.5, Elo 0, 95% CI [-136.97,136.97], 4 pairs, 1 win each + 6 draws).
   Champion stayed `base-b7aba5233904` — correct: a worse/non-proven candidate must not be promoted.
4. Restored the real champion to the remote manifest: after a short GitHub CDN cache delay the status was
   tritium/deuterium/xenon all **in-sync** (b7aba5233904 / f4edee431638 / 0e895999ecd4).
5. Fix: manifest fetches now add a cache-busting query (`?ts=…`) so status/pull don't read a stale
   GitHub CDN manifest immediately after replacing an asset.

This verifies: auto upload -> public fetch -> SHA verification -> local gate -> correct
reject/no-promotion -> remote restore. The positive promotion path is the same gate code
(only accepted=true writes active.bin via fuse_validate/promoteCandidate).
