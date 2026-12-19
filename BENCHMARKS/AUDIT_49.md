# Independent milestone review at 35fd4c5 (#49)

Keep M2 and M9 open. The "Finished and tested" wording in
FINDINGS_PLAIN_ENGLISH.md exceeds the evidence. MILESTONE_FOUNDATION.md
should also qualify its CI coverage claim. At this revision ci.yml omits
tests/foundation_m17_m23.test.mjs. Push runs 50454523505 and 50454520645
succeeded. Sanitizer CI exercises startpos perft and bench only.

## Independent checks on the original revision

Windows AVX2 GCC -O2, net87perm.bin, Node 24, chess.js 1.4.0. make test
passed including FEN checks, 240 plies of NNUE parity, draw policy and
HumanLike. The draw fixture checks a returning key after one knight cycle.
It does not exercise actual threefold adjudication. Differential perft
matched 24/24 at depth 2 seed 1. Core, timing (18 runs), ponder, modular
eval and HumanLike gates passed. All 35 Node tests in the GUI, volunteer,
cloud, community/release/intel, autodev, UCI match and M17-M23 foundation
suites passed. These are local checks. No browser walkthrough, live
deployment, financial transaction or strength measurement was performed.

- M2 still needs the ponder release, reversible history and position
  checks in #31, #33 and #38 reviewed and integrated. See #50 below.
- M4 app.js constructs startpos even for loaded boards. Review #40 with
  #38 before trusting analysis after loading or rejecting a position.
- M9 reproduced 107.8 to 200.0 on five artificial candidate scores over
  300 seeds per skill. This tests temperature ordering only. search.cpp
  assigns -SCORE_INFINITE to upper bounds but copies up to twelve moves
  into the sampler even at MultiPV 1. A helper winning the thread vote
  skips sampling entirely. Require comparable completed lines or explicit
  fallback and check actual sampled choices across positions and threads.
  HumanSkill advertises the whole list as its default without UCI var
  entries. Emit default casual and separate choices, similarly for
  HumanStyle. The gate currently expects the malformed list. En passant
  also misses the capture bonus because the destination is empty.

## Foundation risks for DeepSeek

- M10 counts COMPLETE pending audit as complete. Undo restores an entire
  file without checking for intervening edits. Require an expected version
  before restore and test refusal after an unrelated edit. A successful
  cycle checks core and bench only. Keep selfmod in disposable worktrees.
- M11 reproduced three polling loops with reported concurrency one after
  start and two setBudget(1,50) calls on an idle worker. Retire prior loops
  before restarting. A replica leased at 100 for 5 ms was accepted at 106
  by submitResult without another lease call. Enforce expiry at submission.
- M12 two SpendCap instances opened before either wrote each allowed 7
  against a shared cap of 10. The local ledger retained only 7. Serialize
  the entire read/check/write transaction and retest with two writers
  before any paid use. This was a temporary file simulation.
- M13/M14 research status and rollout transitions accept caller decisions
  without evidence checks. Keep these as records, separate from approval.
- M15 likelihood inputs and thresholds need independent calibration.
  M16 key collisions remain (#36). M17 fractional draw scores alone
  cannot establish stopping error for correlated opening pairs.
- M18/M19 static page and runbook match SITE_OPERATIONS.md. No operational
  monitoring was verified. M20 validate finite rewards in [0,1] before
  updating counts and means.
- M21 reproduced usage 50 against a budget of 40 by enabling background
  before live. Check both activation orders before mutating state.
- M22 incrementalUpdate reported a same-ID status change from suspected
  to rejected as unchanged. Compare content and report changed records.
- M23 install A, upgrade B, upgrade A allowed three rollbacks B, A, B.
  Consume each pending upgrade once. Test repeated version names and
  exhaustion before connecting this ledger to an installer.

## Astra implementation for #50

The baseline ran a benchmark for benccch 1 1 1x. Missing arguments can
leave integers uninitialized before thread and table allocation. Retain
the command and validate all three integers against positive time and
the same resource ranges as setoption before applying either resize.
The new gate failed on the baseline suffix case. On the patch all 14
rejections, readiness checks, 120 mixed commands and legal follow-up
search passed. benccch 1 1 1 completed and normal bench returned 3,125,283
nodes. Range validation does not establish available physical memory.
