# Fusion — Ultra-Efficient Training Architecture (owner, 2026-12-21 14:58 NZDT)

## 1. Fundamental design philosophy

**Computational efficiency, sample efficiency and resource efficiency must be fundamental architectural priorities, not optional future optimizations.**

Design Fusion's entire training infrastructure around extracting the maximum possible learning improvement from limited consumer-grade hardware.

The long-term objective is to achieve competitive training results while minimizing dependence on expensive hardware and cloud computing.

Do not assume that additional computing power is the solution to inefficient training.

## 2. Computational efficiency

Develop a highly optimized training pipeline incorporating, where appropriate:

- Specialized sparse NNUE training operations.
- Optimized CUDA kernels and Tensor Core utilization.
- Kernel fusion and compilation.
- Adaptive batch sizes and gradient accumulation.
- Numerically validated mixed-precision training.
- Asynchronous data loading and preprocessing.
- Efficient CPU-to-GPU data transfers.
- Native multithreaded data processing.
- Memory reuse and efficient allocation.
- Intelligent dataset caching and compression.
- Minimal synchronization overhead.
- Hardware-specific CPU instruction optimizations.
- Automatic identification and resolution of computational bottlenecks.

Avoid unnecessary calculations, repeated evaluations, redundant memory allocations and inefficient communication between workers.

Optimize for actual useful training throughput rather than artificially maximizing hardware utilization.

## 3. Sample efficiency

Maximize the useful information learned from every training sample.

Implement and investigate:

- Intelligent training position selection.
- Dataset deduplication.
- Prioritized experience replay with diversity safeguards.
- Curriculum learning.
- Active learning.
- Knowledge distillation.
- Adaptive teacher-engine search depth.
- Uncertainty-based sampling.
- Hard-example mining.
- Intelligent reuse of existing training data.
- Incremental training and selective retraining.
- Transfer learning between compatible model versions.
- Dataset distillation as an experimental technique.

Avoid spending excessive computing resources on repetitive, low-information or already-mastered positions.

Maintain sufficient training diversity to prevent overfitting, bias and catastrophic forgetting.

## 4. Intelligent resource allocation

Fusion must dynamically determine the most efficient allocation of available resources between Tritium, Deuterium and Xenon.

Implement:

- Automatic hardware benchmarking.
- Hardware-aware workload scheduling.
- Asynchronous distributed workers.
- Dynamic CPU and GPU task allocation.
- Intelligent training job prioritization.
- Adaptive resource budgets.
- Automatic detection of idle computing capacity.
- Independent parallel experiments where beneficial.
- Minimal network communication overhead.
- Automatic recovery and resumable training.

Do not force all three systems to train simultaneously if doing so reduces overall efficiency.

Allocate resources according to expected learning benefit, measured performance, training requirements and available hardware.

## 5. Model-specific efficiency

### Tritium

Prioritize verified Elo improvement per unit of computation, efficient self-play, informative position generation, optimized NNUE training and statistically efficient engine testing.

### Deuterium

Prioritize accurate player modelling, effective personalized coaching and difficulty calibration using the smallest practical quantity of high-quality training data.

Avoid repeatedly analysing games or positions when compatible cached analysis remains valid.

### Xenon

Prioritize measurable playing-strength improvement within strictly fixed and permitted computational budgets.

Train lightweight decision policies that accurately identify when additional search is beneficial and when it would waste resources.

Respect all competition and fair-play restrictions.

## 6. Self-optimizing training infrastructure

Make Fusion capable of continuously evaluating and improving its own training efficiency.

Implement:

- Automated bottleneck profiling.
- Adaptive training configurations.
- Automated hyperparameter experimentation.
- Early termination of unpromising experiments.
- Computational budget prediction.
- Automatic batch-size and worker-count tuning.
- Performance regression detection.
- Historical efficiency tracking.
- Automatic selection of validated, more efficient configurations.
- Safe rollback mechanisms.

Experimental optimizations must be validated before becoming production defaults.

Fusion should become progressively more efficient as it accumulates performance measurements and training experience.

## 7. Consumer-grade hardware optimization

Initially prioritize my existing hardware:

- NVIDIA RTX 5060 Laptop GPU with 8 GB VRAM.
- NVIDIA RTX 4060 with 8 GB VRAM, when available.
- AMD Ryzen AI 9 HX 370.
- Older Intel x86-64 processors supporting AVX2.
- Additional heterogeneous workers in the future.

Optimize the pipeline specifically for limited VRAM, variable CPU performance, ordinary network connections and consumer-grade storage.

Preserve system responsiveness, hardware safety, configurable thermal limits and manufacturer-defined power limits.

Future cloud servers must integrate into the same training architecture without requiring a fundamental redesign.

## 8. Mandatory efficiency metrics

Record and compare:

- Training positions processed per second.
- Useful positions generated per CPU-hour.
- Model improvement per GPU-hour.
- Verified Elo improvement per unit of computation.
- Energy consumption per training cycle, where measurable.
- Training samples required to achieve equivalent improvements.
- GPU memory efficiency.
- CPU and GPU idle time.
- Distributed worker efficiency.
- Network and storage overhead.
- Training convergence speed.
- Estimated financial cost per validated improvement.

Establish reproducible baseline measurements before implementing major optimizations.

Do not claim efficiency improvements without supporting benchmark results.

## 9. Hardware expenditure policy

**Additional hardware and paid cloud computing must be considered a last resort, not the default solution.**

Before recommending additional computing resources:

1. Identify the actual bottleneck.
2. Investigate software and architectural optimizations.
3. Benchmark potential improvements.
4. Evaluate whether existing hardware can be utilized more efficiently.
5. Estimate the expected benefit and cost of additional hardware.
6. Request my explicit approval before any expenditure.

## 10. Non-negotiable requirements

Efficiency must never come at the expense of:

- Training correctness.
- Genuine model improvement.
- Chess playing strength.
- Numerical stability.
- Reproducibility.
- Data privacy.
- Hardware safety.
- Fair-play compliance.

Review existing implementations before adding functionality. Avoid duplication and unnecessary architectural complexity.

Prioritize proven, measurable optimizations before introducing advanced experimental techniques.

**The ultimate objective is not to consume the maximum amount of computing power, but to achieve the maximum amount of genuine learning from the computing power available.**
