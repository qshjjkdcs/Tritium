# Tritium & Protium — Advanced Learning and Ultra-Efficient Training Pipeline

(Owner brief, 2026-12-21; added to the active Fusion/training goal on owner request. The message
was received ending at the bullet shown; no further text was supplied.)

## 1. Primary objective

Conduct a comprehensive audit and improvement of the existing training architecture to maximise
genuine chess-playing improvement per unit of computation, time, energy and financial cost.

The system should combine the computational efficiency of modern NNUE chess engines with
applicable advanced learning techniques used in large language model development.

Prioritise:

- Maximum learning efficiency.
- Maximum useful computational throughput.
- Minimum redundant computation.
- Continuous autonomous improvement.
- Intelligent allocation of limited hardware resources.
- Strong generalisation against unfamiliar opponents.
- Long-term architectural scalability.

The system should extract as much value as reasonably possible from existing consumer hardware
before requiring additional cloud computing resources.

Do not unnecessarily rebuild existing components or duplicate functionality.

## 2. LLM-inspired training methods

Investigate, implement and improve the following techniques, adapting them specifically to
Tritium's NNUE-based hybrid architecture.

### 2.1 Multi-teacher knowledge distillation

- Learn from multiple strong chess engines with different architectural and strategic
  characteristics.
- Dynamically determine which teachers provide the most valuable information for particular
  positions.
- Cache expensive teacher evaluations for future reuse.
- Weight teacher contributions according to measured reliability.
- Prevent excessive dependence on any individual teacher.
- Allow Tritium to discover improvements beyond its teachers through independent [text ends here
  in the received message]

## Owner addition

"Also implement the meta training pipeline too."

Meta-training pipeline: an outer-loop pipeline that learns from the training runs themselves
(adjusts/selects training settings from measured cycle outcomes: e.g. learning rate, epochs,
label budget, curriculum/teacher weights), versions the meta-runs, and only keeps changes that
are measured to help. Must be implemented and verified alongside the rest.

Existing related docs: TRAINING_OBJECTIVES_2026-12-21.md, TRAINING_ACCELERATION_PLAN.md,
TRAINING_METHODS_REGISTER.md, TEACHER_ENGINES.md, FUSION_TRAINING_METHODS_2026-12-21.md,
FUSION_AUX_TRAINING_METHODS_2026-12-21.md.
