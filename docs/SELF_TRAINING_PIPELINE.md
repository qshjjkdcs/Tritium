# Tritium self-training pipeline (owner request, 2026-12-20)

**Goal:** Tritium improves itself: self-play → data → training → evaluation →
accept/reject → **versioned rollout with rollback** — no manual per-run steps.

## Where we are

| Stage | Status | Tooling |
|---|---|---|
| Data prep | building blocks | `training_dataset` (dedupe, splits, `--cache`), `pgn_to_holdout`, `donations_to_dataset`, `synthetic_positions`, `targeted_selfplay`, `curriculum_weights`, `replay_priorities`, `search_allocation`, `teacher_scores`, `warm_start`, `feature_flags`, advanced v1 helpers |
| Evaluation | exists | #75 paired-clock Elo harness + bootstrap (`paired_score`), holdout metrics (M6), `core_gate`, `humanlike_gate`, `make test`, 148 node tests |
| **Version registry** | **this round** | `tools/version_registry.mjs` — candidates, champion pointer, rollback |
| Self-play generator | **missing** | need a UCI self-play runner writing PGNs with version/opening metadata |
| Trainer (NNUE) | **missing (main gap)** | needs an NNUE trainer (bullet-style) + data format; GPU: local RTX 5060 8 GB |
| Orchestrator | missing | run generate → train → evaluate → promote on the self-hosted runner |

## Pipeline stages

**v0 (champion)** = current Tritium engine + `net87perm.bin` (frozen Obsidian 16.0 stays as the
separate comparison baseline).

1. **Generate** — champion (or champion + challenger mix) plays self-play games over frozen
   opening families; save PGN with `{versionId, openingId, startAt}` and results (WDL).
2. **Dataset** — canonical keys, dedupe, deterministic game-level split, cache
   (`training_dataset.mjs`); convert to trainer format.
3. **Train** — candidate network (same architecture) via NNUE trainer; warm-start LR schedule
   (`warm_start.lrAt`), optional advanced techniques (all flags default off).
4. **Evaluate** — (a) all local gates green; (b) paired match candidate vs champion
   (paired openings + colour reversal, pair-bootstrap CI). 
   **Accept rule (proposal):** CI lower bound > 0 for candidate−champion score, no reliability
   failures, gates green. Otherwise **reject** and keep champion.
5. **Promote / roll out** — register the new version in the registry with artifact sha256s;
   promote to champion; previous champion becomes retired. 
6. **Rollback** — one call restores the previous champion (the retired record keeps its
   `previousChampion` pointer).
7. Repeat from 1 with the new champion.

## Version registry (`tools/version_registry.mjs`)

- `createRegistry()` → `{ schema: 1, nextId, champion, versions }`
- `register(registry, {kind, artifacts, parent, note})` → candidate id (`v0001`, …)
- `promote(registry, id)` → champion; previous champion `retired`
- `reject(registry, id)` → rejected (cannot be promoted)
- `rollback(registry)` → restore `previousChampion`
- `history(registry)` → ids in registration order

## Next steps

1. Self-play runner (UCI games → PGN with provenance).
2. Trainer integration (the main missing component).
3. Orchestrator on the self-hosted Windows runner (generate → train → evaluate → promote).

## Progress
- 2026-12-20: version registry (tools/version_registry.mjs) + tests.
- 2026-12-20: self-play generator (tools/selfplay.mjs) - UCI self-play, PGN provenance, test; tiny real game verified.
- 2026-12-20: cycle stage 1 (tools/selftrain.mjs cycle) - self-play -> training_dataset -> dataset.jsonl + stats; tiny run: 1 game/10 plies -> 10 records.
- Still missing: trainer (NNUE), evaluation gate wiring, promote/rollback orchestration, unattended scheduling.
- 2026-12-20: promotion gate (tools/promotion_gate.mjs) + selftrain evaluate subcommand (uci_match -> pair scores -> acceptance); same-engine 4-game smoke: accepted false (score 0.5).

## LLM-technique integration status (round 240)
- WDL labels: dataset_labels.mjs -> selftrain prepare (target 1/0.5/0).
- Curriculum-weighted sampling: curriculum_weights.mjs -> sampleWeight in training.jsonl.
- Prioritized replay: replay_priorities.PrioritizedReplay -> replayProbability per example (alpha .6 beta .4 uniformFraction .1).
- Warm-start LR: warm_start.lrAt -> recipe.lr (warmup+cosine samples).
- Adaptive loss weights: adaptive_loss_weights -> recipe.lossWeights + nextLossWeights().
- Active learning: active_learning.selectForLabeling -> selectActiveLearning(examples,k) with derived uncertainty/novelty features.
- Still to wire: teacher distillation, auxiliary targets, successive halving/PBT, adversarial/targeted self-play, best-of-N/verifier/iterative helpers.
- ALL of these remain heuristics until the NNUE trainer exists; nothing is measured in a trainer yet.

## Runbook (current tools)
```n# 1) self-play -> dataset (uses CC0 opening families)
node tools/selftrain.mjs cycle --engine ./Tritium.exe --version v0001 --dir runs/v0001 --games 4 --movetime 50 --openings BENCHMARKS/clock_pilot/openings.json
# 2) labels + curriculum weights + replay probs + LR/adaptive/PBT/multi-fidelity recipe
node tools/selftrain.mjs prepare --dir runs/v0001
# 3) TRAIN  (pending: NNUE trainer -> candidate network file)
# 4) evaluate candidate vs champion (uci_match + paired bootstrap gate)
node tools/selftrain.mjs evaluate --champion ./Tritium.exe --candidate ./TritiumCand.exe --dir runs/eval1 --games 8 --movetime 50
# 5) version registry: register / promote / reject / rollback
node tools/version_registry.mjs registry.json register engine
node tools/version_registry.mjs registry.json promote v0002
node tools/version_registry.mjs registry.json rollback
```
Note: eval rule = 95% paired-bootstrap CI lower bound > 0 and non-degenerate; pilot only until powered.
- Baseline (2026-12-20 10:08): 4 self-play games, movetime 50, max 200 plies, pilot openings -> 14.5 s wall, 367 records, 347 unique keys, train 367 (val/test 0 at this tiny size).

## NNUE trainer prototype (tools/nnue_train.py, round 282)

First numpy trainer for the Obsidian net. Forward matches the engine bit-for-bit on startpos
(`eval` prints 76; our forward gives 76.25 = 76 after integer truncation).

- Reads net87perm.bin (FW 13x2x6x64x1536 int16, FB 1536, L1W 8x1536x16 int8, L1B 8x16,
  L2W 8x32x32, L2B 8x32, L3W 8x32, L3B 8). Note L2 orientation: l2 = l1o @ L2W[bucket] + L2B.
- Features: king-bucket[rel king], colour (own/opponent), piece type, relative square;
  mirror sq^7 when king is on files e/f/g/h. Activation: clip(acc[:768],0,255) *
  clip(acc[768:],0,255) >> 9 (two perspectives, 1536 values); L1 int8 then L1Mul=1/16256.
- Loss: logistic on WDL target (1/0.5/0), weighted by sampleWeight; SGD per sample (float
  shadow weights, quantise int16/int8 only at write).
- CLI: `python tools/nnue_train.py --data training.jsonl --net net87perm.bin --out cand.bin --epochs 5 --lr 0.002`
- Smoke (367-record dataset, 5 epochs): loss 0.7481 -> 0.7143; candidate rebuilt with
  EVALFILE=cand_test.bin gives startpos eval -28 (champion +76); build command:
  `make clean; make -j4 nopgo build=avx2 EVALFILE=cand.bin` then restore with make clean + default.
- NOT strength-validated (367 records only, likely too little). Next: more self-play data,
  better LR schedule (recipe.lr), replay/curriculum weights, validation loss, and a proper
  paired-match gate before any promotion.
- Trainer validation run (round 283): 20 self-play games (20 ms, pilot openings) -> 30.2 s, 2,728 records (opening 869 / middlegame 776 / endgame 1083); 5 epochs SGD lr .002: train loss .7822 -> .6997, val loss (10%, 272 rows) 1.0022 -> .7075, best-val checkpoint; candidate eval startpos -17 vs champion 76; 8-game 10 ms match champion 4W 4D 0L (descriptive only, not a gate).
- Trainer scaling run (round 285): 60 self-play games (20 ms) -> 84.3 s, 7,583 records (opening 2714 / middlegame 2223 / endgame 2646). 10 epochs SGD lr .002: train loss .7461 -> .6928, val loss (758 rows) .9056 -> .7032 best (epoch 9), 711 s. Built candidate: 8-game 10 ms match champion 8W-0L-0D (100%) -> the prototype trainer currently DEGRADES strength while val loss falls. Not promotable; needs a stronger training recipe/larger data/more epochs or LR tuning.
- Decisive-boost experiment (round 286): --decisive-boost 3, 3 epochs lr .002 on 7,583 records -> val best .7044 (epoch 1), startpos cp 58.9. At 10 ms candidate scored .75 (8g seed1; 24g seed2 12W 12D 0L; 16g seed3 gate .75 degenerate accepted=false; 32g seed4 .75 degenerate); champion-vs-champion control at 10 ms 16 draws (.50). BUT at 50 ms: 16 games score .03125, elo -596.5, CI [-Inf, -394] -> rejected. Low-time edge is an artefact; no promotion. Gate working as designed (degenerate CI also rejects).
- Low-LR test (round 287): lr .0002, 3 epochs, 7,583 records -> val .9056 -> .7435 (slower improvement than lr .002), startpos cp -42.5. At 50 ms: champion 7W 1D 0L vs candidate -> still much weaker. Conclusion: both .002 and .0002 SGD on ~7.5k self-play records degrade strength; the trainer prototype is not yet usable for promotion (need far more data / stronger recipe e.g. larger-net-style training).
- 200-game dataset (round 289): 308.3 s, 26,633 records (opening 6822 / middlegame 9053 / endgame 10758). 1 epoch lr .002: val 1.0116 -> .7007 (best), 272 s; startpos cp -26.8. 50 ms match: champion 8W-0L-0D -> still degrades strength. Bigger data alone is not the fix; the training recipe needs work (talk to ChatGPT 12:05).
- Skip-draws test (round 290): 200-game dataset has 21,735 draws / 2,456 wins / 2,442 losses -> decisive-only 4,898 rows. 1 epoch lr .002: val 1.4873 -> .7302, startpos cp -93.3; 50 ms champion 8W-0L. Draw-heavy targets are not the whole story either: any SGD step on this data (even 1 epoch) shifts eval massively (76 -> -27/-93). Trainer recipe still unsolved; waiting for ChatGPT 12:05.
- Head-only test (round 291): --freeze-features --freeze-l1 (train only L2/L3), 1 epoch lr .002 on 26,633 records: val 1.0116 -> .7084, startpos cp -17.1; 50 ms champion 8W-0L. All simple SGD variants degrade strength; the trainer recipe remains unsolved (ChatGPT co-work 12:05).
- Eval-collapse diagnostic (round 294, tools/nnue_evalcheck.py): cand_e1 (26.6k, 1 epoch lr .002) vs champion on 400 rows: pearson .109, sign agreement .518, mean|c-diff| 399 cp; champion std 758.8 cp vs candidate std 69.1 cp (mean +153.9 -> -10.0 cp). cand_head: pearson .339, std 132.6. cand_decisive: pearson .073, std 123.9. => Candidates collapse evaluations toward 0; the WDL logistic on the draw-heavy targets (83% 0.5) makes 'predict 0.5 everywhere' optimal. Val loss improves by destroying information. FIX DIRECTION: target from search score / lambda / lower draw weight or self-distill eval, scale-preserving loss.
- Batch + search-target trainer work (round 294): mini-batch averaged gradients (--batch 32) mostly fixes the eval collapse: pearson .855 vs .109, sign .833, std 433 (was 69), val .825; 50 ms champion 5W 3D 0L (.813) — better than 8-0 but still weaker. tools/search_targets.mjs generates depth-5 search cp targets (2039 rows, 1.46 s); --target-field searchCp MSE: val 5.19 -> 2.83 but still collapses (std 778 -> 115, pearson .068) — needs batching too.
- Round 295 (post-PR77): merged forward matches engine for Black-to-move (raw -65.67 vs engine 65). Re-added --target-field searchCp with correct UCI cp->raw conversion (raw = cp*2.4, out = cp*.006). 1 epoch lr .002 on depth-5 search targets (2039 rows): val MSE .2698 -> .1580, corr .970, sign .798, std 890 -> 690. 8 games 50ms seed5: champion 2W 1L 5D (56.3%) near parity; 24 games 50ms seed7 gate: candidate score .2917, Elo -154 [-232,-89] -> rejected. Major progress vs 8-0 collapse but still weaker.
- Round 296: full depth-5 search targets for all 26,633 rows (15.7 s), 1 epoch lr .002 after exclusions: val MSE .3364 -> .1730, BCE .5865 vs champion .5927, corr .978, std 603 vs 822. 16g 50ms seed7 champion +3-3=10 (50.0%, exact parity); 32g 50ms seed9 gate: candidate score .4531, Elo -32.7, CI [-100.4, +32.7] -> accepted=false (CI spans zero). Big improvement from -154; candidate near parity, not proven stronger. (Trainer is now ~6.6 s/epoch after PR77 perf fixes.)
- Round 297: 3 epochs on depth-5 search targets (lr .002): best val .1646 (e3), BCE .5863, sign .830, std 600; 32g 50ms seed10 gate: score .4063, Elo -65.9 [-124.5,-21.7] -> rejected (worse than 1-epoch -32.7). 1 epoch preferred.
- Round 298: depth-8 search targets on 1/5 sample (5,287 rows, 37 s); 1 epoch lr .002: val MSE .3068 -> .1353, BCE .5915 vs champion .6040, corr .981; 32g 50ms seed11 gate score .3438, Elo -112 [-177,-44] -> rejected. Depth-5 full-set 1-epoch candidate (-33) remains best.
- Round 299: 64-game 50ms seed12 gate for cand11 (depth-5 full 1-epoch): score .4297, Elo -49.2, CI [-83.0,-16.3] -> rejected. Combined with seed9 (32g, -32.7) the candidate is ~-45 Elo: near parity was optimistic. Best trainer result still not promotable.
- Round 303: depth-5 full search targets, 1 epoch lr .0005 (lower than .002): val MSE .1604, BCE .5850, corr .987, sign .809, std 620. 16g seed13 50ms = 50.0% (2W2L12D); 32g seed14 gate: score .4844, Elo -10.9, CI [-54.7,+32.7] -> not accepted (CI spans 0). Lower LR is better than .002 (-49).
- Round 304: lr .0002 1 epoch depth-5 search targets: val MSE .1663, BCE .5848, corr .991, sign .817, std 644. 16g seed15 50ms: A 2W1L13D (A 53.1%); 32g seed16 gate: score .5156, Elo +10.9 CI [-32.7,+54.7] not accepted; 64g seed17 gate: score .4766, Elo -16.3 CI [-49.2,+16.3] not accepted. Combined ~ parity, not proven stronger (lr .0005 gave -10.9 [−54.7,+32.7]).
- Round 306: anchored L3 head (--anchored-head --epochs 3 --lr .01, outcome-mix .1, max-drift 8) on bench4: BCE .589927 vs champion .590057, corr .999999, mean drift 1.47 cp; 32g seed18 gate score .5156, Elo +10.9 [-32.7,+54.7] -> not accepted. No strength claim.
- Round 310-311: PR #78 merged (eb572fa): restored --batch + --target-field searchCp, exact depth-5 labels (exactScore; 26,509 kept in 65 s), batch-step LR schedule. Batch 32 searchCp lr .002 1 epoch: BCE .5870, corr .996, sign .821, std 709, drift 91.6; 32g seed19 gate: score .4844, Elo -10.9 [-65.9,+43.7] -> not accepted (parity again). No promotion.
- Round 312: added --wdl-mix (mix WDL BCE into searchCp MSE). mix .5, lr .0005, 1 epoch exact depth-5: BCE .5852, corr .989, sign .824, std 623; 32g seed20 gate score .5313, Elo +21.7 [-43.7,+88.7] -> not accepted (CI spans 0). No promotion.
- Round 321: wdl-mix .5 candidate 64g seed21 gate: score .375, Elo -88.7 [-149.8,-32.7] -> rejected; the +21.7 from the 32g seed20 was noise. All trainer candidates remain rejected; v0001 champion stays.
- Round 335: depth-8 FULL search targets (26,428 kept, 305 s), 1 epoch lr .0005: val MSE .1496, BCE .5860, corr .986, sign .877, std 617; 32g seed22 gate: score .4375, Elo -43.7 [-124.5,+21.7] -> not accepted. Depth-5 low-lr (-10.9/-16.3) remains the best.
- Round 338: depth-5 search targets, 1 epoch lr .0005 with --freeze-features (train only L1/L2/L3): BCE .5860, corr .988, sign .798, std 606; 32g seed23 gate: score .4219, Elo -54.7 [-112.3, 0] -> rejected.
- Round 341: continued training from best candidate (lr .0005 depth-5) 1 more epoch at lr .0002: BCE .5858, corr .999, sign .955, drift 19 cp; 32g seed24 gate: score .4844, Elo -10.9 [-54.7,+32.7] -> not accepted (same as base).
