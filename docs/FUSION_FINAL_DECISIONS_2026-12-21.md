# Fusion — Final Implementation Decisions and Approval (owner, 2026-12-21 16:02 NZDT)

Evan approved all outstanding implementation requests. Autonomous development is authorised; make reasonable technical decisions, document and validate experimentally; ask humans only for genuine blockers/permissions/expenditure.

## 1. Deuterium — concrete training spec
- Data: public appropriately licensed human games (initially a SMALL representative Lichess sample, not the whole DB); calibration games Tritium vs players of different skill; teacher-engine evaluations of human moves; tagged tactical/positional exercises; voluntarily submitted user games & coaching feedback; simulated calibration games for initial testing (clearly distinguished from genuine human data).
- Input features: board position & game phase; player rating & time control; actual move; teacher eval before/after; move quality & eval loss; tactical/positional mistake categories; historical player performance; time spent on decisions when available.
- Architecture: lightweight gradient-boosted model for mistake prediction/classification; Bayesian or Glicko-style player skill estimator with uncertainty; small NN for personalised difficulty selection once sufficient data exists. No unnecessarily large NNs.
- Targets: player skill & rating uncertainty; probability of mistake categories; probability of solving a position; expected performance vs engine difficulty settings; appropriate difficulty for next game/exercise; chess concepts needing reinforcement. Goal = genuine human learning, not merely Elo.
- Output: versioned Deuterium model package (parameters, feature definitions, calibration stats, compatibility info, validation results). Individual player profiles separate from global models.
- Implement working dataset generator, trainer, validator, model loader. Ingest server feeds this pipeline; it is not a trainer.

## 2. Xenon — concrete training spec
- Data automatically via controlled Tritium searches and engine-vs-engine matches. Per selected position record: board & phase; remaining time & permitted compute budget; search depth & node count; eval changes between iterations; PV instability; candidate move disagreement; search convergence; baseline search results; results from alternative resource-allocation policies; actual computational cost of each alternative.
- Labels: whether additional search improved move selection; estimated benefit of extra nodes; whether position needed a temporary burst; best search configuration within budget; when extra computation stopped being useful; whether a burst wasted later-valuable resources. Counterfactual labels from alternative configs under controlled conditions. Stronger reference searches + controlled game outcomes for validation; do NOT assume deeper = correct.
- Architecture: lightweight GBDT or small MLP predicting: expected marginal benefit of extra search; evaluation uncertainty; recommended resource allocation; burst activation probability; burst termination conditions. Export compact versioned policy format Tritium can evaluate with minimal runtime overhead. Later RL/contextual bandit experiments allowed.
- Validation: Xenon-enabled vs baseline Tritium on identical permitted hardware/time/resource budgets; measure verified Elo, decision latency, computational efficiency. Strict competition rules/fair play — no unauthorized compute or external assistance.

## 3. GPU NNUE training approval
- YES integrate the CUDA NNUE trainer into Fusion's worker. GPU preferred when GPU available + sufficient labelled data + compatibility checks pass + memory/resource limits permit; otherwise CPU fallback or data generation.
- Implement the missing labelled-data pipeline. COMPLETE cycle: Self-play → Position extraction → Teacher evaluation and outcome labelling → Data filtering → Dataset preparation → GPU NNUE training → Checkpointing → Engine validation → Model promotion or rejection.
- Do NOT replace Tritium's self-play worker; self-play and NN training are complementary stages.

## 4. Mandatory ultra-efficient architecture
Efficiency is fundamental. Prioritise computational, sample, energy, memory/storage efficiency; intelligent resource allocation; minimal redundant computation; minimal expensive-hardware dependence. Implement async data preparation, adaptive batching, sparse ops, efficient CUDA, dataset dedup, prioritized sampling, cached teacher evaluations, incremental training, early termination of unpromising experiments. Share compatible datasets/cached evaluations across Tritium/Deuterium/Xenon. Profile the pipeline before complex optimisations; measure real improvement.

## 5. Concurrent training
- Three independent functional job types under a shared resource-aware scheduler: concurrent when resources exist, sequential when more efficient, dynamic CPU/GPU allocation, independent checkpointing, automatic prioritisation, contention prevention, recovery from interrupted jobs, local and cloud workers, heterogeneous hardware. Do not force simultaneous GPU execution if it lowers aggregate throughput. Auto-select most efficient arrangement.

## 6. CPU enforcement approval
- Approved OS-level CPU resource caps; platform-native, Windows first; limits apply to worker subprocesses as well as parents; preserve responsiveness/safety/user limits; do not bypass thermal/power protections.

## 7. Standalone packaging approval
- Approved Node-independent worker packaging: bundle components so Fusion needs no manual Node install or tools copy. Secure guided installation for GPU-specific dependencies where needed. Test packaged app in clean environment.

## 8. Live telemetry
- Complete integration of CUDA trainer and all jobs into worker/status/UI: training loss, validation loss, positions/samples per second, training progress, ETA when reliably estimable, last checkpoint, CPU & GPU utilisation, RAM & VRAM, dataset generation progress, active backend, worker status, model validation results, historical efficiency improvements. NEVER fabricate progress/performance.

## 9. Acceptance criteria (not complete until)
1. Tritium completes a genuine self-play-to-GPU-training cycle.
2. Deuterium generates/imports real data and trains, validates, loads a model.
3. Xenon generates search telemetry, labelled datasets, trains/validates/loads a policy.
4. Fusion schedules all three training systems.
5. Concurrent training works within configured limits.
6. Interrupted jobs resume from checkpoints.
7. Standalone packaged app works without manual Node.
8. Live telemetry accurately reflects actual activity.
9. Efficiency benchmarks recorded against reproducible baselines.

## 10. Autonomous development
These specs are sufficient authorisation to proceed. Make reasonable technical decisions, document them, validate experimentally. Do not stop for unspecified details. Review existing code before adding functionality to avoid duplication. Begin functional/lightweight before experimental complexity. Continue improving efficiency. Extra hardware / paid cloud remain last resort.
