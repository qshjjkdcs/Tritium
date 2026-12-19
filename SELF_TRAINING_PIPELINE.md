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
