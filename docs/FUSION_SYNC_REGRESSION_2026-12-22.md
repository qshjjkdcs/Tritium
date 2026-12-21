# Fusion sync regression check — 2026-12-22 (new Tritium/Xenon/Deuterium goal, round 1)

Owner requires: repeatedly check that new Xenon/Deuterium/Tritium fixes do **not** disrupt the
training-sync path between them and Fusion.

Repeatable command:
```
node tools/fusion_sync_regression.mjs
```
(optional: `--state-dir fusion-runs/nnue`, `--engine ./Tritium.exe`)

It checks, read-only against the remote except for downloading to a temp directory:
1. `tools/fusion_sync.mjs status` — tritium/deuterium/xenon local manifests in-sync with remote.
2. Pull into a fresh temp device-B dir — all three pipelines download and SHA verify (tritium-nnue-*.bin,
   deuterium-*.json, xenon-*.json).
3. Engine UCI startup prints `EvalFile loaded ...\fusion-runs\nnue\active.bin`.
4. Namespace separation — Tritium active.bin is a large NNUE file; Deuterium/Xenon are separate JSON models.

## Run result 2026-12-22 (pass)

- tritium local/remote `b7aba5233904` in-sync
- deuterium local/remote `261a5b5b5d4d` in-sync
- xenon local/remote `124ec0afb0b0` in-sync
- fresh pull: three files downloaded, `sha verified b7aba5233904 / 261a5b5b5d4d / 124ec0afb0b0`
- engine: `EvalFile loaded C:\Users\ihfie\Documents\Tritium\fusion-runs\nnue\active.bin`
- `SYNC REGRESSION: PASS`

This is the baseline check to run after every Xenon/Deuterium/Tritium change batch and before any release.

## Post-release check � v0.1.81 (SHA 2A26C853�55F2)

Downloaded the actual release asset Tritium-0.1.81.exe and ran: UCI conformance 22/22; tools/fusion_sync_regression.mjs --engine <release exe> ? PASS (three namespaces in-sync, fresh-pull SHA verified, released exe loads fusion-runs/nnue/active.bin, models separate).
