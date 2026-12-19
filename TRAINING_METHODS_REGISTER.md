# Training Methods Register

Status: `DRAFT (Phase 0)` · Owner: DeepSeek · Review: Astra

All 45 LLM-inspired training techniques, initially `NOT STARTED`. Each entry
must later gain: purpose in modern AI training; adaptation to chess;
mathematical objective; required data; implementation design; integration
dependencies; computational requirements; failure modes; testing procedure;
measured contribution to playing strength. Status values:
`NOT STARTED | UNDER RESEARCH | APPROVED FOR IMPLEMENTATION | IN DEVELOPMENT |
IMPLEMENTED | VALIDATED | REJECTED`.

Tier classification (from the prompt): **Tier 1** established foundations;
**Tier 2** controlled extensions; **Tier 3** experimental research only.

## Group A — Supervised learning and data acquisition

| # | Technique | Tier | Status |
| --- | --- | --- | --- |
| 1 | Large-scale supervised pretraining | 1 | NOT STARTED |
| 2 | Multi-teacher knowledge distillation | 1 | NOT STARTED |
| 3 | Synthetic training-data generation | 1 | UNDER RESEARCH |
| 4 | Contrastive learning | 2 | NOT STARTED |
| 5 | Masked-position prediction | 3 | NOT STARTED |
| 6 | Curriculum learning | 1 | NOT STARTED |
| 7 | Dynamic data mixture optimisation | 2 | NOT STARTED |

## Group B — Preference optimisation and reinforcement learning

| # | Technique | Tier | Status |
| --- | --- | --- | --- |
| 8 | RLHF | 3 | NOT STARTED |
| 9 | RLAIF | 2 | NOT STARTED |
| 10 | DPO | 2 | NOT STARTED |
| 11 | KTO | 3 | NOT STARTED |
| 12 | PPO | 2 | NOT STARTED |
| 13 | GRPO | 2 | NOT STARTED |
| 14 | RLVR | 1 | NOT STARTED |
| 15 | Process Reward Models | 2 | NOT STARTED |
| 16 | Outcome Reward Models | 2 | NOT STARTED |
| 17 | Rejection sampling | 1 | NOT STARTED |
| 18 | Reward-model-guided policy optimisation | 3 | NOT STARTED |

## Group C — Self-improvement and independent learning

| # | Technique | Tier | Status |
| --- | --- | --- | --- |
| 19 | Iterative self-training | 1 | NOT STARTED |
| 20 | Self-play reinforcement learning | 1 | NOT STARTED |
| 21 | Population-based training | 2 | NOT STARTED |
| 22 | League-based training | 1 | NOT STARTED |
| 23 | Adversarial training | 2 | NOT STARTED |
| 24 | Hard-example mining | 1 | NOT STARTED |
| 25 | Continual learning | 2 | NOT STARTED |
| 26 | Meta-learning | 3 | NOT STARTED |
| 27 | Few-shot adaptation | 2 | NOT STARTED |
| 28 | Self-reflection and iterative refinement | 2 | NOT STARTED |

## Group D — Architecture and training efficiency

| # | Technique | Tier | Status |
| --- | --- | --- | --- |
| 29 | Mixture of Experts | 3 | NOT STARTED |
| 30 | LoRA and parameter-efficient adapters | 3 | NOT STARTED |
| 31 | Multi-task learning | 2 | NOT STARTED |
| 32 | Representation learning | 1 | NOT STARTED |
| 33 | Auxiliary-task training | 2 | NOT STARTED |
| 34 | Quantisation-aware training | 1 | NOT STARTED |
| 35 | Knowledge and dataset distillation | 2 | NOT STARTED |
| 36 | Online distillation | 3 | NOT STARTED |
| 37 | Elastic Weight Consolidation | 3 | NOT STARTED |
| 38 | Adaptive learning-rate optimisation | 1 | NOT STARTED |
| 39 | Curriculum-aware sampling | 2 | NOT STARTED |
| 40 | Synthetic preference-data generation | 2 | NOT STARTED |

## Group E — Inference-time reasoning and verification

| # | Technique | Tier | Status |
| --- | --- | --- | --- |
| 41 | Test-time compute scaling | 2 | NOT STARTED |
| 42 | Best-of-N candidate generation | 2 | NOT STARTED |
| 43 | Search-augmented reasoning | 1 | NOT STARTED |
| 44 | Verifier-guided training | 1 | NOT STARTED |
| 45 | Iterative generate-evaluate-update training | 2 | NOT STARTED |

## Implementation rule

Do not implement all techniques at once. Build a dependency graph, identify
compatible combinations, and implement in controlled stages. Some methods
(e.g. PPO vs GRPO) are alternatives to be compared, not combined. A technique
is never marked IMPLEMENTED/VALIDATED on the basis of a placeholder or
interface alone.

