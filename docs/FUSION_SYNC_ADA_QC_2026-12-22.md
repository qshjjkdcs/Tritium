# Fusion sync and Ada compatibility check, 22 December 2026 NZDT

**Hold for hardware and release verification.** No public model or release
was changed. All hardware tests used one Windows machine, an RTX 5060 Laptop
GPU and PyTorch 2.11.0+cu128. The public GitHub release was read anonymously.
No second physical computer or RTX 40 device was available.

## What transfers

The public Tritium manifest and local active file both contained
`b7aba52339040fd65f66b18e8e84a079f8bad19746a1633a65818ccfec358b8f`,
the original net89perm.bin. Training on one machine only affects another
through a validated and published champion. Local positions, rejected
candidates, checkpoints and optimizer history do not pool across machines.
The Deuterium and Xenon namespaces contain separate JSON artifacts. Pulling
stages those files separately. It does not install them as NNUE weights.

A fresh machine needs the matching Fusion and Tritium executables together
in a writable folder. Start Fusion to pull, then restart the adjacent Tritium
after local promotion. A running UCI process retains its loaded network.
An unrelated copy of Tritium in another folder will not see the new file.
Use FUSION_SYNC=pull for public downloads without writes or FUSION_SYNC=0
for offline work. Normal operation can publish with repository write access.
A receiver does not need a token.

### Changes

* Anonymous pull and status bypass credential lookup. Manifest schema, tag,
  pipeline, kind, filename and byte count are checked. A downloaded file
  must match the manifest digest. The worker rechecks the staged file and
  current parent before running the local gate. It ignores prior receipts
  after failed or unchanged pulls and retries failed validations. Cached
  decisions include parent, candidate, engine digest and match parameters.
* Pull at startup and recheck Tritium at cycle boundaries after five minutes
  when more than 90 seconds remain. Sync is not a service running outside
  Fusion. Long-running cycles can delay checks.
* Publishing requires registry and active digest agreement, a promoted
  candidate with an accepted gate and a parent matching the shared head.
  Local bases cannot roll back the shared champion. A divergent publisher
  fails closed. Reconcile with the shared champion before publishing again.
  Content-addressed weights are read back before pointer replacement.
  The pointer is also read back. On failed replacement the publisher tries
  to restore the previous manifest if the slot is empty. GitHub asset
  replacement is not atomic. Concurrent writers, outages, and stale clients
  remain operational risks. No live write or concurrent-writer test was run.
* Checkpoints carry the initial network digest. Switching parent or using a
  legacy checkpoint without provenance restarts from the active network.
  A same-parent test resumed epoch 600 at 601. Swapping in a different
  network restarted at epoch 1. Keep a backup of older training state.
* Fusion launches its own UCI processes with TRITIUM_FUSION_WORKER=1.
  The matching core bypasses desktop settings before allocating threads
  and hash. Normal desktop launches still load preferences. A regression
  test alternates both modes and checks the settings file byte for byte.
  Use the matched core because older binaries ignore this flag.
* The worker records the actual nested validation score in HPO and gives
  no reward to skipped batches. The first standalone trial exposed a
  skipped test-only batch previously recorded as zero and a real 0.453125
  score also recorded as zero. The final run recorded 0.3125 correctly.

## Evidence

| Check | Observed |
|---|---|
| Public read regression | All three manifests matched local files. A fresh pull verified separate artifacts and the engine announced active.bin. |
| Final isolated receiver | A deliberately zeroed 30,905,920-byte starting fixture faced the downloaded public network over 32 games at 15 ms per move. The public network won 22, drew 10 and lost 0. The real gate promoted it in 24.849 s of match time. The restarted engine reported the sibling active.bin, its file digest matched the public model and UCI returned readyok. |
| Mock release | Two independent registries exercised upload, restored pointer after simulated failure, unchanged push, stale base protection, staged pull and rejection of corrupt bytes and wrong pipeline. Synthetic approval was confined to this fixture. |
| Final standalone Ada UI | Started from Fusion-Ada.exe without system Node on PATH. Extracted bundled Node and tools, created sibling Tritium.exe, reported edition ada and pulled anonymously. CUDA graph replay ran 300 epochs on 858 training rows in 7.4009 s. Reload checked 64 positions. Both auxiliary jobs completed. |
| Validation | The cycle took 128.7 s including 73.814 s for 32 games. Candidate score 0.3125, rejected. The normal base remained active. No evidence of improved playing strength. |
| Settings isolation | Desktop used 3 threads, 32 MiB hash, MultiPV 2, Elo 1000, HumanLike on, Boost. Fusion used 1 thread, 64 MiB, MultiPV 1, Elo 2800, HumanLike off, Normal. Desktop settings persisted. |
| Companion applications | Matching Xenon and Deuterium windows opened, responded and closed. Fusion and Xenon subsystem diagnostics ran. Their full interactive behavior was outside this test. |
| Regression suite | 46 passing Node tests including Fusion, settings, sync, EvalFile, Deuterium and Xenon pipelines. |

The weakened fixture tests the acceptance path only. No claim about competitive
strength follows from it. Both receiver directories used the same physical
computer. The final receiver and UI ran concurrently for part of the test.

## Matched desktop build

The existing v0.1.81 Ada and generic executable files were byte-identical.
The filename selects the edition. PyTorch provides CUDA kernels. The local
PyTorch architecture list included sm_86. NVIDIA documents
[8.6 binary compatibility with Ada 8.9](https://docs.nvidia.com/cuda/ada-compatibility-guide/index.html).
This does not verify the target laptop's drivers, PyTorch installation,
VRAM or sustained performance.

The private test build uses develop 272a3ee plus the working-tree Fusion
changes, AVX2 and a rebuilt Windows resource. All four entry points use
SHA-256 `c32be1a708a05ded248b67de1666abdaa17d841023d676da8f733bacc7f0b754`.
The tested set is in dist/Fusion-Ada-QC-272a3ee. Keep it separate from
older extracted tools. The tracked repository executables and archived
bundle were left alone. Do not mistake those files for this candidate.

To reproduce in a separate build directory, use the following procedure.

1. Build a bootstrap core with the existing resource and matching base net.
2. Run `node tools/package_fusion.mjs --out dist/fresh-runtime --core <bootstrap-exe> --version 0.1.81-qc --bundle`
   from the source tree. Choose an unused output directory. The packaging
   tool clears its output directory. The Windows tar implementation must
   support ZIP. The bundle includes node.exe, tools and net89perm.bin.
3. Copy the generated fusion-bundle.zip into the isolated build root before
   running `mingw32-make -j4 nopgo build=avx2 EVALFILE=net89perm.bin`.
   The icon resource now depends on this ZIP. Verify the bundle is fresh
   whenever worker sources change. Copy the resulting core under all four
   entry-point filenames. Do not distribute an intermediate bootstrap build.
4. Run the settings test with FUSION_QC_ENGINE pointing to the new core.
   On a separate RTX 40 host, use a fresh folder, read-only sync and a CUDA
   Python. Check the GPU identity, candidate reload, complete validation,
   manifest digest, effective UCI network and job teardown. Check that a
   rejected candidate leaves active.bin unchanged. Repeat after any new
   main-engine or plugin changes. Confirm upload with an authorized test
   store before release. Existing release gates still apply.
