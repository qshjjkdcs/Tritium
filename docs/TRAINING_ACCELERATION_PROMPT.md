# Tritium — Supplementary Training Acceleration and Efficiency Prompt

## 1. Purpose and integration

This supplementary instruction applies to both development agents (DeepSeek and ChatGPT). Preserve the existing master prompts, Obsidian-derived NNUE architecture, modular evaluator, opponent adaptation objectives, and autonomous improvement pipeline. Audit existing code and requirements before implementation; reuse and extend existing components rather than duplicating them. Resolve conflicts explicitly and do not restart completed milestones unnecessarily. DeepSeek remains the primary implementer; ChatGPT provides architectural review, difficult problem solving and quality control under the existing collaboration rules.

Optimize validated playing strength gained per CPU-hour, GPU-hour, dollar and elapsed training hour, rather than raw sample throughput alone. Do not assume any technique guarantees improvement. Maintain legal chess behavior, general playing strength, inference speed and reproducibility.

## 2. High-priority training techniques

1. **Adaptive search allocation:** Use cheap preliminary searches and allocate deeper node budgets to uncertain, tactically complex, surprising or teacher-disagreement positions. Keep a random deep-search control sample to detect selection bias. Store search budgets and label confidence; do not treat shallow labels as equally reliable. Explore randomized search caps and selective reanalysis inspired by KataGo, adapted to alpha-beta search rather than copied directly from MCTS.
2. **Prioritized experience replay:** Sample useful mistakes, large evaluation residuals, unexpected moves, rare tactical motifs and opponent-model errors more frequently. Maintain a uniform replay fraction, capped weights, diversity quotas and correction for sampling bias where appropriate. Recompute stale priorities periodically.
3. **Multi-teacher distillation:** Use compatible strong teachers such as Stockfish, Leela Chess Zero and Obsidian. Normalize score perspective, mate scores and WDL calibration. Compare teacher reliability by position category on held-out data. Use disagreement to request deeper labels; avoid expensive ensemble labeling of every sample. Respect licenses and attribution requirements.
4. **Curriculum learning:** Adjust the distribution of tactical, positional, opening and endgame examples according to measured weaknesses and learning progress. Maintain mixed difficulty and representative general-play data; avoid rigid easy-to-hard schedules that cause forgetting.
5. **Warm-start and incremental training:** Initialize compatible candidates from validated checkpoints, preserve optimizer state when appropriate, and use controlled learning-rate schedules. Compare against periodic fresh baselines. Validate any architecture migration or feature mapping before reusing weights.
6. **Intelligent dataset filtering:** Canonicalize positions without losing relevant rule state, remove redundant or invalid records, track provenance and label quality, and maintain diversity by phase, opening, evaluation range and opponent type. Split train/validation/test by game or related position clusters to prevent leakage. Cache expensive labels with teacher version and search configuration.
7. **Targeted self-play:** Generate additional games from weakness clusters, balanced opening pairs, difficult endgames and strategically informative positions. Retain ordinary self-play and independent opponents to prevent narrow specialization.
8. **Asynchronous pipeline:** Decouple self-play, teacher labeling, filtering, shuffling, training and validation through bounded queues and versioned datasets. Profile bottlenecks; batch data transfers, prefetch samples, use efficient binary storage and parallel CPU workers. Implement backpressure, checkpoint/resume, deterministic seeds where practical and crash recovery. Avoid uncontrolled stale data or resource contention.
9. **Mixed precision and hardware optimization:** Benchmark FP16/BF16 training where supported, with appropriate accumulation precision and loss scaling. Tune batch size, data loading, memory layout and kernel utilization. Preserve NNUE export compatibility and validate integer inference parity. Use profiling before adding complexity.

## 3. Advanced and experimental techniques

Implement these behind feature flags only after a stable baseline exists. Rank experiments by expected benefit, cost and technical risk. Abandon or defer unsuccessful experiments without blocking other milestones.

- **Auxiliary learning objectives:** Test WDL, future evaluations, tactical motif prediction, opponent next-move prediction and calibrated uncertainty. Use training-only heads when possible to avoid slowing live NNUE inference. Measure gradient interference and tune loss weights.
- **Active learning:** Select new labels using uncertainty, disagreement, novelty and expected learning value per unit cost. Preserve exploration and representative sampling.
- **Meta-learning and adaptive opponent curriculum:** Train across diverse opponents, styles, strengths and search budgets. Test fast adaptation to previously unseen opponents, with strict held-out opponent splits. Prefer lightweight opponent-specific state or modules over expensive live retraining; preserve a robust general-play fallback.
- **Population-based training:** Maintain a small, budget-limited population of candidates and periodically compare or adapt hyperparameters. Prefer inexpensive successive-halving experiments before full population runs.
- **Continual learning and knowledge retention:** Combine historical replay, checkpoint distillation and optional regularization to prevent catastrophic forgetting. Test old and new skills separately.
- **Adversarial self-play:** Discover exploitable weaknesses using diverse challengers and historical snapshots. Verify improvements against independent engines to avoid overfitting to a single challenger.
- **Targeted search control:** Mine informative alternative moves and counterfactual positions for training; keep experimental search changes isolated from the production engine until validated.
- **Adaptive loss weighting:** Adjust competing objectives using validation performance and gradient diagnostics; constrain weights to prevent collapse or domination by noisy auxiliary labels.
- **Multi-fidelity optimization:** Screen ideas with smaller datasets, shorter training runs and low-cost matches, then allocate larger budgets only to promising candidates. Confirm finalists at realistic time controls.
- **Quantization-aware training:** Test training that accounts for production integer precision, clipping and rounding. Compare exported network accuracy, speed and playing strength against ordinary quantization.

## 4. Autonomous training loop

Continuously collect authorized self-play, teacher and user-feedback data; validate and version it; prioritize and label positions; train candidate checkpoints; run independent tests; promote only statistically supported improvements; and repeat. Treat user feedback as untrusted training input until validated. Keep live opponent adaptation separate from global model promotion. Use adaptation only in permitted engine matches or analysis environments.

Maintain an immutable last-known-good checkpoint, rollback capability, experiment history, dataset manifests, configuration hashes and resource accounting. Reject corrupted data and failed candidates automatically. Autonomous improvement means autonomous experimentation and validated promotion, not a guarantee that every cycle improves strength.

## 5. Evaluation and acceptance gates

- Establish a reproducible baseline before optimization. Measure Elo with uncertainty intervals, wall-clock training time, CPU/GPU hours, cost, samples processed, label quality, inference speed, memory use and opponent adaptation performance.
- Compare techniques under equal compute budgets and, separately, equal training-data budgets. Use ablations to isolate contributions; report negative results.
- Test paired openings with reversed colors, multiple independent opponents, realistic time controls, tactical/endgame regression suites and unseen opponent profiles. Use statistically appropriate sequential testing or fixed-sample tests with predefined stopping rules; do not promote based on training loss alone.
- Measure adaptation latency, move-prediction calibration, performance against unseen opponents and worst-case degradation versus the non-adaptive baseline.
- Require legal-move correctness, stable UCI behavior, NNUE export parity, acceptable nodes per second and no unacceptable regression before promotion.
- Never claim a speedup or Elo gain without measurements. If an optimization only shifts costs elsewhere, account for the entire pipeline.

## 6. Resource management and development priorities

First profile and establish baselines; then prioritize filtering/caching, adaptive search allocation, replay, teacher distillation, asynchronous processing, warm-start training and hardware optimization. Introduce curricula and targeted self-play incrementally. Schedule advanced experiments only after core functionality is stable.

Use local resources within configured limits; support optional volunteer CPU workers without making them a dependency. Validate contributed results, isolate untrusted inputs and preserve reproducibility. Do not provision paid cloud resources or exceed approved budgets automatically. If extra compute is justified, report the expected benefit, estimated cost, alternatives and required approval using the existing batched human-intervention workflow. Continue independent work while awaiting approval.

Regularly review all training techniques for measurable improvements. Keep experimental modules removable and documented. Do not let this supplementary prompt derail existing milestones or force implementation of techniques that are already present or empirically ineffective.

## 7. Research references

- David J. Wu, Accelerating Self-Play Learning in Go: https://arxiv.org/abs/1902.10565
- KataGo training methods (adaptive search, surprise weighting, auxiliary objectives): https://github.com/lightvector/KataGo/blob/master/docs/KataGoMethods.md
- KataGo self-play training infrastructure: https://github.com/lightvector/KataGo/blob/master/SelfplayTraining.md

These references provide inspiration, not proof of transfer to Tritium. Verify applicability to its NNUE and alpha-beta architecture experimentally.
