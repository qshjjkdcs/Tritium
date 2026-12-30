# Evidence log

Numbers gathered so far (as of 2026-12-19 night goal, round 7). Descriptive
only â€” no strength or calibration claim is made from these small samples.

## Stockfish sf_19 matches (paired openings, chess.js adjudication)

Tritium.exe vs stockfish-windows-x86-64-universal.exe, 30 ms/move unless noted.

| batch | movetime | games | W | L | D | score |
|---|---|---|---|---|---|---|
| initial | 100 ms | 2 | 0 | 1 | 1 | 0.25 |
| match4 (seed 3) | 30 ms | 4 | 0 | 4 | 0 | 0.00 |
| match6 (seed 4) | 30 ms | 6 | 0 | 4 | 2 | 0.167 |
| match6b (seed 5) | 30 ms | 6 | 0 | 3 | 3 | 0.25 |
| match6c (seed 6) | 30 ms | 6 | 0 | 3 | 3 | 0.25 |
| match6d (seed 7) | 30 ms | 6 | 0 | 3 | 3 | 0.25 |
| match6e (seed 8) | 30 ms | 6 | 0 | 3 | 3 | 0.25 |

**Aggregate: 36 games â€” 0W, 21L, 15D â†’ score 0.208, descriptive Elo â‰ˆ âˆ’232,
SPRT LLR âˆ’0.181 (bounds Â±2.944) â†’ continue.** (SPRT preset elo0=âˆ’1.5,
elo1=+1.5, alpha=beta=0.05; see `tools/bench_stats.mjs`.)

## Holdout prediction on real human games

Lichess public API, rated blitz sample from one account; non-standard variants
and FEN setups skipped. Tool: `tools/pgn_to_holdout.mjs` â†’ `holdout.exe`.

| sample | usable | train / test | positions | coverage | uniform top1 / logLoss / ECE | adaptive top1 / logLoss / ECE |
|---|---|---|---|---|---|---|
| max=100 | 90 | 72 / 18 | 474 | 10.1% | 3.16% / 3.395 / 0.0246 | 8.86% / 3.251 / 0.0239 |
| max=400 | 348 | 278 / 70 | 1938 | 12.8% | 3.66% / 3.340 / 0.0254 | 12.23% / 3.128 / 0.0377 |

Adaptive top-1 / log loss improve on real games; ECE slightly worsens â€”
calibration remains an open problem. Coverage is low because the data is small.

## Gates (same day, after #48 re-land)

- make test passes; 60 Node tests pass; differential perft 24/24; timing
  stress 18 runs OK; fuzz 120 malformed commands OK; core/ponder/modular/
  humanlike/shadow gates OK.

- After match6f (seed 9, 0W 5L 1D): aggregate 42 games 0W 26L 16D, score 0.190, Elo about -252, SPRT continues.

- After match6g (seed 10, 0W 2L 4D): aggregate 48 games 0W 28L 20D, score 0.208, SPRT continues.

- After match6h (seed 11, 0W 3L 3D): aggregate 54 games 0W 31L 23D, score 0.213, SPRT continues.

## Validation sweep (round 13, after M11 fixes + M6 alpha hook)
- 62 Node tests pass; make test exit 0; shadow-check 'Offline shadow regression passed'; core gate OK.

## Holdout, 1000-game sample
- 868 usable: 694 train / 174 test, 4927 positions, coverage 15.0%.
- uniform top1 4.16%, logLoss 3.297, ECE 0.0206; adaptive top1 13.54%, logLoss 3.047, ECE 0.0336.

## Validation sweep (round 22)
- Node tests, make test exit 0, core gate OK, humanlike gate OK after option assert fix + holdout hooks.

## #55 validation with assertions enabled
- Built with OPTIMIZE='-O1 -UNDEBUG' (asserts active): HumanLike true + HumanSkill master + go depth 3 returned bestmove without an assertion abort. Rebuilt normally afterwards; humanlike gate OK.

## Rough strength estimate (conventional baseline only)
- 54 games vs sf_19 at 30 ms/move: score 0.213 -> -227 Elo relative (normal-approx 95% CI on score 0.104-0.322 -> about -375 to -129 Elo; ignores draw variance; small sample).
- No absolute rating measured. If sf_19 at that TC sits around 3300-3500 on typical lists, Tritium's conventional baseline would be roughly 3000-3300 (ballpark inference only).
- Adaptive/humanlike options off; no strength claim for the adaptive layer.

## Independent-player temperature check (300 games, DrNykterstein, rated blitz)
- 300 usable, coverage 8.6%, top1 9.06% both temps.
- T=1.0 logLoss 3.13861 ECE 0.024401 brier 0.920856; T=1.1 logLoss 3.13324 ECE 0.024332 brier 0.919255.
- T=1.1 slightly better on both logLoss and ECE on an independent player -> consistent small benefit; defaults still 1.0 (not tuned on data).

- Round 38: all 62 Node tests pass after the M6 temperature changes + autodev edits.

- Round 42: 63 Node tests pass (incl. tests/baseline200.test.mjs: UCI handshake, legal-move checks, checkmate -> 0000).

## Tritium 200 baseline sanity match
- node tools/uci_match.mjs --engine-a ./Tritium.exe --engine-b 'node baseline200/tritium200.mjs' --games 2 --movetime 50 --seed 21: Tritium +2 -0 =0 (100%). Baseline works in the match harness (matched file match200.json).

## Calibrated temperature default (round 50)
- Default T=1.1 adopted in ResponsePredictor; holdout default rebuilt: 1000-game logLoss 3.040146, ECE 0.028376 (was 3.047459 / 0.033555). make test exit 0.

## Post-M6 gate sweep (round 57)
- core gate, differential 24/24, timing 18 OK, ponder OK, modular 5 OK, humanlike OK, fuzz 120 OK, shadow-check OK, make test exit 0, 64 node tests pass.
- BENCHMARKS/HOLDOUT_REAL_DATA.json updated with post-positionKey numbers.

## M5 weakness scan, real human games (1000-game sample test split)
- 174 test games, 4927 observer moves, flagged 100 (2.03%). Tool: tools/weakness_scan.cpp (build: mingw32-make -f tools/weakness_scan.mk weakness-scan build=avx2).

## Weakness scan across samples (test splits)
- 1000-sample: 174 games, 4927 moves, 100 flagged, 2.03% (hist {0:64,100:27,300:1,500:6,900:2}).
- 400-sample: 70 games, 1938 moves, 36 flagged, 1.86% (hist {0:20,100:13,500:2,900:1}).
- 100-sample: 18 games, 474 moves, 12 flagged, 2.53% (hist {0:11,100:1}).
- independent player: 60 games, 2736 moves, 50 flagged, 1.83% (hist {0:26,100:20,500:3,900:1}).
- Flag rate consistent ~1.8-2.5%; mostly small SEE losses.

- Round 72: 65 node tests pass (incl. weakness_scan fixture); humanlike gate OK; clock 22:11.

## Side=b validation (same 1000-game sample, black moves predicted)
- coverage 14.0% (679), top1 12.87%, logLoss 3.0735, ECE 0.0458 (white: 15.47%, 13.66%, 3.0359, 0.0277).
- weakness_scan black: 94 flagged of 4849 (1.94%) vs white 100/4927 (2.03%).
- Note: black-side calibration is worse; a side-specific temperature may be a future experiment.

- Round 97: 86 node tests pass; make test exit 0 (after training-acceleration v1 modules).

- Round 106: 89 node tests pass (time 22:27).

## Six ChatGPT PRs integrated (07:00 NZDT 2026-12-20, develop/main 0b56c39)
- #59 M4 board pieces + donation storage failures; #61 training splits/dedup; #62 M6 probability underflow; #64 future leakage + mixed-player holdouts; #65 M16 preflight; #66 training guards/curriculum/teacher comparisons. All six passed CI (108 combined Node tests).
- IMPORTANT correction (#64): the previous player-benchmark evaluated games backwards and sometimes the wrong player. Corrected prediction accuracy 16.67% vs 4.86% uniform baseline. Calibration still needs improvement. Treat old holdout numbers as superseded.
- Local after merge: make test exit 0; 108 node tests pass after rebuilding holdout.

## Corrected chronological-player benchmark (reproduced round 1)
- node tools/pgn_to_holdout.mjs data/human_sample1000.pgn --player german11 | holdout.exe
- 4283 decisions, 694 covered; top1 0.16671 vs uniform 0.04856; logLoss 2.93906 vs 3.24419; ECE 0.03778 vs uniform 0.01909.
- Matches BENCHMARKS/M6_CHRONOLOGY.md. Old file-order/White numbers are superseded. Calibration still needs improvement.

## Chronological calibration split study (exploratory, 2026-12-20)
- Dev = german11 games before 2026-12-18 (580 train / 146 test games per converter 80/20); final = 2026-12-18..19 (113 train / 29 test = 80 covered decisions).
- Dev temperature sweep (logLoss / ECE): T=1.0 2.9643/.0452; 1.1 2.9530/.0471; 1.2 2.9436/.0469; 1.4 2.9294/.0438; 1.6 2.9201/.0396; 1.8 2.9142/.0384; 2.0 2.9110/.0350; 2.4 2.9103/.0322.
- Final-period check: T=1.0 3.0589/.0435; 1.1 3.0512/.0508; 1.2 3.0452/.0431; 1.4 3.0371/.0338; 1.8 3.0315/.0366; 2.0/2.4 similar. Uniform ECE .0324.
- Interpretation: higher temperature helps on both dev and the small final period (logLoss), ECE on final ~.034-.037 ~ uniform .032; test period tiny (80 covered) -> exploratory only. No default temperature change made; need larger independent period + paired intervals before changing the default from 1.1.

## ChatGPT PRs #67, #72, #73 integrated (round 9)
- #67 M5/M6 explicit target + training cutoff check; #72 M7/M8 baseline move + objective cost reporting; #73 local synthetic teacher workload measurement vs full acceptance.
- After merge: make test exit 0; 124 node tests pass (holdout rebuilt); core gate OK; main=develop=ba62aa1+docs.

## ChatGPT M6 calibration pre-score lock (logged 07:25 NZDT)
- New untouched public corpus: CC0 Lichess January 2013 standard archive, SHA256 8963b6a1620a0e9c77e5515a0744ec133e86869487188af047bb0a74400dee37.
- Jan 1-10 UTC history only; 180/300/600+0; top 60 accounts by history volume (lexical ties); round-robin 3 disjoint cohorts; prior two targets excluded; freeze each target history.
- Development Jan 12-17, shrinkage Jan 19-23, untouched final Jan 25-31 (+1-day embargoes). No final outcomes inspected.
- Fit top-hit isotonic PAVA on covered development predictions only; preserve ties/rank with uniform/top-group mixtures; weight {0,.25,.5,.75,1} chosen by covered calibration log loss (ties prefer lower). Compare frozen T=1.1 alpha=.5 and lexical uniform on identical final decisions. Report fixed 10-bin top ECE, natural log loss, paired differences with 2,000 whole-game percentile bootstrap replicates (seed 1927), covered and overall. No tuning on final, no promotion.
- ChatGPT reserved tools/holdout.cpp forecast export and tools/m6_calibration.mjs for this study (offline only, no production changes).

## PR #74 merged: frozen isotonic calibration study (spent data, no promotion)
- 808 untouched Lichess Jan-2013 games, 17 targets, 27,969 decisions (2,730 covered); weight 0.75 chosen on separate calibration cohort.
- Calibrated logLoss 3.01217 / ECE 0.02597; incumbent T=1.1 3.06155 / 0.03725; uniform 3.25616 / 0.01315.
- Paired vs incumbent: logLoss -0.04938 [-0.05372,-0.04516], ECE -0.01128 [-0.01574,-0.00786]; vs uniform logLoss -0.24399 but ECE +0.01281 [+0.01076,+0.01473].
- Mixed result -> NO promotion. Final data spent; new dates/accounts needed before any design change. BENCHMARKS/M6_ISOTONIC.md/.json + PAIRED_ELO.md.
- After merge: make test exit 0; 130 node tests pass.

## Owner-directed paired Elo pilot claimed (07:34 NZDT)
- ChatGPT: 50 unique ECO families, 10+0.1 single concurrency, BENCHMARKS/PAIRED_ELO.md protocol; candidate = reversible time-allocation challenger (no M6 or live policy change); registration before play; no interim strength decisions; asked to avoid concurrent compute-heavy runs on this host.

## Elo pilot pre-game registration frozen (07:38 NZDT)
- Frozen at cc73a146, registration.json SHA256 63b903842ba5a4d9144dc0bdafd776ee9537a995e3d63a96532f08db7e80c7cf. Old 40d8a197 = 0.025 standard optimum cap; new 6704ad8f = 0.032. Preflight UCI decision differed (old Bd3 vs new Nc3). 50 paired families, 10+0.1, single concurrency, no result-based stops, no promotion.

## Elo pilot result - PR #75 (owner-directed, registered cc73a146)
- Treatment: optimum-time cap 0.025 -> 0.032; 50 families x 2 reversed games at 10+0.1, serial, pre-registered.
- Result: new 4W 89D 7L (48.5%); pair counts [0,6,41,3,0]; -10.43 Elo, whole-pair 95% interval -31.35 to +10.43. No flags/illegal/crashes/missing telemetry. 84 repetition draws.
- Old 1,468.608 s / 1,822,057,811 nodes; new 1,509.039 s / 1,838,586,691 nodes.
- Pilot only - no basis to increase the cap; keep old. No production engine change. Tooling separate from live policy.

## PR #75 merged: Elo tournament controller + registered 100-game time-allocation pilot (tooling only)
- 50 paired families, 10+0.1, registration cc73a146; candidate 0.025 -> 0.032 cap was -10.43 Elo (95% CI -31.35..+10.43) => keep old, no production engine change.
- After merge: make test exit 0; 137/137 node tests pass.

## PR #76 merged: fresh M6 account-disjoint transfer plan (design only)
- Retires Jan 2013 (spent). Fresh CC0 Lichess April-July 2014 windows for history/fitting/shrinkage/final; excludes all prior accounts; excludes guests/bots; 180+0 and 300+0 only; UTC days 2-27; top 300 by April history volume assigned cyclically to fit/shrinkage/final. No data accessed or scored yet.

## Rating context note (user-driven ChatGPT investigation, from 08:36)
- CCRL rates Obsidian 16.0 (Tritium's upstream) at 3604 on one CPU; ChatGPT built that exact version and current Tritium with the same compiler and network, comparing 100 positions (moves/scores/nodes/speed) before using it as a proxy.
- Context only - not a Tritium rating claim until the comparison lands.

## CI RED: GitHub Actions billing block (from 19:33 UTC / 08:33 NZDT)
- Since PR #75 merge (e2f7365) every workflow run fails: jobs have runner_id=0, no steps, no logs.
- Check-run annotation: 'The job was not started because recent account payments have failed or your spending limit needs to be increased. Please check the Billing & plans section in your settings'.
- Account-level issue for owner (Evan) to check: GitHub Settings > Billing & plans > Actions spending limit/minutes. Not a code failure.
- Local gates still pass: make test exit 0; 137/137 node tests; core gate OK.
- Mitigation: push trigger now main only (was develop+main) to halve duplicate Actions usage; PRs still trigger CI.

## CI FIXED via self-hosted Windows runner (09:30 NZDT, ae6c722)
- GitHub-hosted Actions blocked by billing ('account payments failed or spending limit'). Fix without paying: registered a self-hosted runner (tritium-local) at C:\\Users\\ihfie\\actions-runner (v2.339.1) with labels self-hosted,Windows,X64; running via run.cmd background process.
- New workflow .github/workflows/ci-selfhosted.yml (runs-on self-hosted Windows; powershell steps): checkout -> MinGW PATH -> npm ci -> nopgo build -> shadow/holdout/weakness builds -> make test -> 148 node tests -> core gate -> humanlike gate.
- Old Linux ci.yml set to workflow_dispatch only while billing is blocked.
- First run 50535617894: build-and-test completed success on tritium-local.
- Runner is a user-level background process; after reboot it must be restarted (run.cmd) or installed as a service.
- 2026-12-20 12:20 PR #77 (ChatGPT co-work) merged as c22b88f: NNUE trainer fixes — side-to-move perspective order (ours had White first even when Black to move: wrong for all Black-to-move positions), signed-square derivative for l1 in (-1,0), L1 scale factors, game-split contract, quantised val loss, bounded anchored L3 head (--anchored-head, --outcome-mix, --max-drift). ChatGPT measurements: perspective fix restores eval std 107 -> 741 raw units, both fixes 729; bounded head 833 vs champion 834, mean drift 1.65, val BCE .589893 vs .590057. 5 python tests + 164 Node tests pass. 8 50ms games all draws -> degenerate gate rejected; no promotion/Elo claim.
- 2026-12-20 13:37 PR #78 (ChatGPT co-work) merged eb572fa: restores --batch + --target-field searchCp lost in merge; search_targets.mjs exactScore (only exact depth cp, no mate/bounds, multipv 1) and newGame per example; batch-step cosine schedule; tests 6 python + 165 node. ChatGPT: 225 val rows fresh depth-5 stride-10: search-supervised BCE .595775 vs outcome-only .599167 vs champion .600014; search drift higher; no promotion/Elo claim.
- 2026-12-20 17:25 PR #80 merged b081ac6: Deuterium 0.1.0 optional post-game coach (plugins/deuterium): offline PGN analysis via separate UCI process, MultiPV legality checks, signed mate studies (verified PV length to checkmate), private opt-in player model, practice boards. ChatGPT implemented from owner DEUTERIUM.md prompt; DeepSeek reviewed score/mate + uncertainty. 11 deuterium tests + 165 node tests pass; CI step added.
- 2026-12-20 17:30 DeepSeek independently reproduced Deuterium benchmark (plugins/deuterium/benchmark.mjs ../../Tritium.exe, 8 archived games at depth 6): 1158 decisions, success 1043, uncertain 102, review 5, forced 8, deeper 1, 22.68 s (ChatGPT reported 26.60 s). Matches claims.

### 2026-12-27 · Astra M2 check against develop 78abe96 (#49)

The new draw-policy regression failed before the change after ...d7-d5
with a white pawn on e5 pinned against Ke1 by Re8. The core distinguished
the d6 target from the same board without capture rights. Normalizing the
target in both FEN and move execution fixes the key for all callers. Five
fixtures cover pins, horizontal discovery, a second capturer and check evasion.

Windows MinGW AVX2 -O2 nopgo and make test passed, including 240 plies
of NNUE parity. Core gate passed 110 positions, 3060 branches and 91005
leaves. Differential perft matched 32/32 at depth 2 with seed 27. UCI
passed 23/23. The GUI donation and M16 gate suites passed 14 tests and
the Fusion control, auxiliary training and mobile suites passed 32 tests.
This targeted review leaves the wider Fusion and mobile implementation,
thread stress, sanitizer runs and search speed unverified. No Elo estimate.

### 2026-12-28 · M2 follow-up on PR #103

Develop remained at 78abe96. Extended the differential gate to compare all
six FEN fields with chess.js in addition to legal replies. The tracked
Tritium.exe retained d6 for the pinned e5 pawn. The AVX2 build from
393caff passed twice with 114 positions, 3088 branches and 91284 leaves,
including four double pushes through UCI. Draw-policy tests passed, as
did all 14 GUI donation and M16 gate tests. CI, sanitizer and performance
verification remain outstanding. No new DeepSeek commits or escalations.
