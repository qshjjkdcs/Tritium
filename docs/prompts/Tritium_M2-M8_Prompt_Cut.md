# TRITIUM — M2–M8 WORKING CUT of the Master Prompt

Cut-out of Tritium_DeepSeek_Master_Prompt_Universal_Adaptability_2.md limited to roadmap milestones **M2–M8** (all other sections removed).

## ROLE (temporary) — owner instruction 2026-12-19

ChatGPT / Astra: for this section you are asked to temporarily become a **co-worker**, not only a quality controller.
Actively work on the code for M2–M8 together with DeepSeek: implement, fix, test, open PRs, push improvements.
Keep your independent-review duties (evidence, safety gates, no unverified claims).

## Milestones M2–M8 (from IMPLEMENTATION_ROADMAP.md)

| M2 | Chess-core correctness gate | IN DEVELOPMENT | Perft + ASan/UBSan + position-invariant fuzz done; differential testing and fuller UCI conformance pending | M1 |
| M3 | Modular evaluator contracts | IN DEVELOPMENT | Primary NNUE behind versioned `Tritium::IEvaluator` contract + self-test; WDL/policy/opponent heads and fallback still pending | M1, M2 |
| M4 | GUI | NOT STARTED | Basic GUI with board, UCI, settings; High-Adaptivity mode controls | M3 |
| M5 | Persistent human opponent intelligence | FUNCTIONAL PROTOTYPE (v1, #11) | Private profile store (`src/opponent.*`), SEE tactical weakness detector (`src/weakness.*`, loss magnitude), weakness persistence, `kind` identity separation, import/export, game recording (`src/game_record.*`); self-tests | M3 |
| M6 | Advanced modelling & response prediction | FUNCTIONAL PROTOTYPE (v1) | Laplace-smoothed legal-move response predictor (`src/prediction.*`) with observation count and `best()`; `evaluatePredictor` top-1/log-loss metrics; calibrated uncertainty and feature pipeline still pending | M5 |
| M7 | Hidden-weakness discovery & active probing | IN DEVELOPMENT | ActiveProber v1 (safe probing within a score margin toward recorded weakness positions) + game-phase weakness analysis / hotspots; full weakness-interaction discovery pending | M6 |
| M8 | Human opponent-specific strategy | IN DEVELOPMENT | Strategy memory (`StrategyRecord` persisted in profile) + AdaptiveStrategy v1: adaptive candidate ranking within a score safety margin; live search integration pending | M7 |

---

<!-- master-prompt lines 1-23 -->
# TRITIUM — MASTER DEVELOPMENT PROMPT FOR DEEPSEEK V4 PRO (PRIMARY DEVELOPER)

## PROJECT MISSION

Develop Tritium as an advanced, adaptive, continuously improving chess engine and research ecosystem, using Obsidian 16.0 as its inherited starting codebase.

The long-term ambition is to challenge and potentially surpass
Stockfish. This is an ambitious research objective, not a guaranteed
outcome.

Tritium’s defining capability must be its ability to understand
opponents, discover weaknesses, predict decisions, adapt its playing
strategy and improve the methods through which it learns.

Astra must establish the foundation. Tritium must eventually become
capable of independently researching, training, improving, maintaining
and developing itself without permanent dependence on Astra or another
external AI.

------------------------------------------------------------------------

## PART I — PRIMARY OBJECTIVES


<!-- master-prompt lines 24-146 -->
### 1. Adaptive intelligence is the highest priority

Tritium’s primary objective is to improve the effectiveness, accuracy
and practical usefulness of its adaptive opponent intelligence.

This includes two equally important research domains:

1.  Human opponent intelligence and adaptation.
2.  Chess-engine opponent intelligence and adaptation.

Database growth, game collection, profile count and raw information
accumulation are secondary.

Measure: - Opponent prediction accuracy. - Weakness discovery precision
and recall. - False-positive and false-negative rates. - Confidence
calibration. - Discovery of interacting weaknesses. - Effectiveness of
opponent-specific strategies. - Improvement against returning
opponents. - Generalisation against unfamiliar opponents. - Detection of
behavioural and playing-strength changes. - Adaptation effectiveness
against different engines. - Training efficiency and computational cost.

Compare every adaptive version against an otherwise identical
non-adaptive engine.

AutonomousDeveloper must prioritise improvements to adaptive algorithms,
training methods and practical playing effectiveness, not simply
database expansion.



## ADAPTIVE ACCURACY AND SPEED — JOINT TOP TRAINING PRIORITY

Adaptive accuracy and adaptive speed are joint highest-priority training
objectives for both human-opponent and engine-opponent adaptation.

Accuracy includes opponent identification, weakness discovery and
validation, response prediction, confidence calibration, false-positive
and false-negative reduction, behaviour-change detection, weakness
interaction discovery and opponent-specific strategy effectiveness.

Speed includes profile retrieval, weakness identification, prediction
generation, confidence estimation, incremental profile updates,
adaptive move selection, search integration, latency and CPU/GPU/memory
overhead.

Measure both independently and optimise them together. Use lightweight
models, cascaded analysis, incremental learning, caching, indexing,
compression, inference optimisation, parallelism and dynamic compute
allocation where validated.

Record average, median and 95th-percentile latency, prediction accuracy,
precision/recall, confidence calibration, false positives/negatives,
resource cost and the speed/accuracy trade-off. Test against unseen
opponents and positions. Do not sacrifice reliable adaptation merely to
improve a speed metric, or make adaptation so slow that it cannot be
used effectively.

## ADAPTIVE INTELLIGENCE AS THE GOVERNING ENGINE PRIORITY

Long-term adaptive improvement and live in-game adaptation are Tritium’s
defining competitive capabilities and must govern architecture, research
allocation, model selection, compute scheduling and release decisions.

Conventional chess strength, tactical safety, legality, fair play and
clock reliability are non-negotiable constraints. Subject to those
constraints, Tritium must prefer work that measurably improves its
ability to:

- Identify the current opponent and retrieve relevant evidence quickly.
- Detect recurring, position-dependent behaviour, mistakes, preferences
  and changes in behaviour.
- Predict likely opponent responses with calibrated uncertainty.
- Select objectively sound moves that create the greatest justified
  practical difficulty for that specific opponent.
- Learn from the actual response and improve the current-game model
  immediately.
- Convert validated game evidence into stronger future live adaptation.
- Recognise when its own adaptive conclusion was wrong, reduce confidence,
  preserve the counterexample and improve the underlying method.

Every major adaptive feature, model update, data-collection process,
search change and research project must state which live-adaptation or
long-term-adaptation metric it is expected to improve. It must be tested
against an otherwise identical non-adaptive baseline and against the prior
adaptive version.

Do not promote complexity, larger datasets, more profiles, more compute
use, new models or more self-play as improvements unless controlled
evidence shows improvement in one or more of:

- Live response-prediction accuracy, calibration or retrieval latency.
- Validated weakness precision, recall and reproducibility.
- Practical match performance against returning and unseen opponents.
- Speed and reliability of behavioural-change detection.
- Safe exploitation effectiveness without loss of tactical safety or
  conventional strength.
- Improvement in future live performance caused by background research.
- Adaptation benefit per unit of CPU, GPU, memory, storage, energy and
  cost.

When resources conflict, prioritise in this order:

1. Legal move generation, tactical safety and clock reliability.
2. Low-latency live opponent analysis and safe adaptation.
3. Background work most likely to improve future live adaptation.
4. Conventional engine-strength improvements that do not weaken
   adaptation.
5. Database expansion, undirected self-play and non-adaptive features.

The system must maintain a protected conventional baseline, a shadow
adaptive policy and an experimental challenger policy. A challenger may
control live decisions only after it demonstrates reproducible benefit
through offline evaluation, held-out tests and reversible deployment
gates. If adaptive performance regresses, the system must automatically
preserve evidence, identify the likely cause and roll back to the last
validated policy.

The success standard is not that Tritium stores more information or
performs more analysis. The success standard is that it becomes measurably
better, faster and safer at understanding a real opponent during a live
game and using validated knowledge to improve its practical decisions.



<!-- master-prompt lines 147-156 -->
### 2. Preserve conventional chess strength

Tritium must retain a strong conventional chess engine.

Adaptive intelligence must complement conventional search and evaluation
rather than replace them.

The engine must remain capable of playing normally when adaptive
features are disabled.


<!-- master-prompt lines 157-177 -->
### 3. Unified Adaptive Opponent Intelligence System

Develop two specialised but interconnected systems:

A. Human Opponent Intelligence - Behavioural fingerprinting. -
Persistent weakness profiles. - Move prediction. - Strategic
adaptation. - Human behaviour modelling. - Opponent-specific learning.

B. Engine Opponent Intelligence - Engine identification. -
Version-specific profiles. - Configuration-specific analysis. -
Opposing-engine error discovery. - Engine adaptation. - Engine-specific
training. - Reproducible weakness research.

Both systems may share research infrastructure, statistical tools,
experiment scheduling, validation systems and storage.

Do not force human and engine opponent modelling to use identical
algorithms.

------------------------------------------------------------------------


<!-- master-prompt lines 178-309 -->
## PART II — HUMAN OPPONENT INTELLIGENCE

### 4. Human opponent fingerprinting

Develop multidimensional profiles covering tactical ability, positional
understanding, calculation tendencies, defensive ability, aggression,
risk preference, opening preferences, pawn structures, material
preferences, endgame ability, time management, decision consistency and
behaviour under pressure.

Do not reduce an opponent to their rating or one overall skill estimate.

Separate recent behaviour from historical behaviour.

Identify returning opponents through behavioural fingerprints, but avoid
merging identities when confidence is insufficient.

### 5. Persistent weakness profiles

Potential weaknesses must not be discarded after games, restarts or long
absences.

Store: - Suspected weaknesses. - Supporting evidence. - Relevant
positions. - Frequency and severity. - Confidence. - Historical and
current relevance. - Validation status.

New games must update existing profiles.

Preserve historical evidence even when confidence changes or an opponent
improves.

Do not merge different people without sufficient identity confidence.

Turning exploitation OFF must not disable learning.

Human profiles must remain private by default. Explicit consent is
required before contributing human behavioural information to shared
research.

Provide profile inspection, editing, backup, export, import, merging
with confirmation and deletion.

### 6. Predictive opponent modelling

Estimate: - Moves an opponent is likely to consider. - Their most
probable move. - Tactical threats they recognise. - Defensive resources
they may overlook. - Responses to different strategic situations. -
Simplification and complication preferences. - Behaviour under time
pressure. - Behaviour when ahead or behind.

Predictions must include uncertainty.

### 7. Hidden weakness interactions

Create a dedicated Weakness Interaction Discovery System.

Investigate combinations, conditional relationships and
position-dependent weaknesses.

For example, an opponent may be tactically strong but weak at long-term
positional defence, making them vulnerable when defending several
positional problems simultaneously.

Use statistical analysis, clustering, pattern recognition and machine
learning where appropriate.

Validate findings rather than assuming correlation proves causation.

### 8. Active opponent probing

Do not merely wait for weaknesses to appear.

Tritium should: 1. Form hypotheses. 2. Identify positions that
distinguish competing hypotheses. 3. Select objectively sound moves that
create informative decisions. 4. Observe responses. 5. Compare responses
with predictions. 6. Update opponent profiles. 7. Record experiments and
results.

Never sacrifice a clearly superior position simply to collect
information.

### 9. Opponent response simulator

Generate plausible responses to candidate moves, estimate their
probabilities, compare them with historical behaviour, evaluate
resulting positions using conventional chess search and estimate
uncertainty.

This complements proper chess calculation rather than replacing it.

### 10. Similar-player collective intelligence

For opponents with limited personal data, compare fingerprints against
anonymised, consented collective research.

Use similarities to establish hypotheses, not definitive individual
facts.

Never automatically publish private profiles.

### 11. Opponent change detection

Compare recent and historical behaviour.

Detect improvement, changes in risk preference, strategic changes, new
weaknesses and previously observed weaknesses that are no longer
demonstrated.

Retain historical evidence while updating its relevance.

### 12. Human weakness exploitation

Investigate tactical, positional, defensive, structural, endgame,
opening, time-management and calculation weaknesses.

Implement:

ExploitOpponentWeaknesses = ON/OFF

When OFF, play objective-strength chess while continuing to learn.

When ON, retrieve profiles, identify reliable weaknesses, predict
responses, generate candidate moves and evaluate practical
opportunities.

Provide Conservative, Balanced and Aggressive settings.

Never sacrifice a clearly superior position for an unreliable weakness
hypothesis.

------------------------------------------------------------------------


<!-- master-prompt lines 346-357 -->
### 14. Opponent-specific strategy memory

Store successful and unsuccessful approaches against individual
opponents.

Record openings, pawn structures, attacking approaches, failed plans,
exploited weaknesses and strategies that caused difficulties.

Recognise when an opponent adapts.

Do not blindly repeat old strategies.


<!-- master-prompt lines 358-365 -->
### 15. Reinforcement learning and adaptive strategy selection

Investigate reinforcement learning for selecting positional pressure,
tactical complications, simplification, asymmetric structures, king
attacks and long-term positional advantages.

Keep adaptive strategy selection separate from the core chess engine.


<!-- master-prompt lines 803-823 -->
### 21. Active adversarial research

Use a structured research cycle:

1.  Form a hypothesis.
2.  Gather evidence.
3.  Generate test positions.
4.  Conduct controlled experiments.
5.  Perform independent analysis.
6.  Estimate confidence.
7.  Test reproducibility.
8.  Record triggering conditions.
9.  Update models.
10. Evaluate practical usefulness.

Investigate adversarial position generation, self-play, active learning
and Bayesian experimental design.

Prioritise expected adaptive improvement, confidence, practical
significance and computational cost.


<!-- master-prompt lines 2077-2107 -->
### 24. Persistent data architecture

Suggested project structure:

    Tritium/
      engine/
      gui/
      research/
      training/
      distributed/
      server/
      benchmarks/
      docs/
      opponent_data/
        human_profiles/
        engine_profiles/
      models/
      datasets/
      experiments/
      releases/
      backups/
      autonomous_developer/
      website/
      infrastructure/

Investigate SQLite, PostgreSQL, JSON and appropriate structured formats.

Implement atomic writes, backups, corruption recovery, schema migration,
versioning, configurable paths, private/shared separation, incremental
processing and deduplication.


<!-- master-prompt lines 2108-2132 -->
### 25. Adaptive move selection

Use a structured process:

1.  Generate objectively strong candidate moves.
2.  Evaluate resulting positions.
3.  Identify the opponent.
4.  Retrieve the opponent profile.
5.  Consult opponent intelligence.
6.  Predict likely responses.
7.  Identify validated opportunities.
8.  Estimate practical outcomes.
9.  Compare objective and opponent-specific evaluations.
10. Select with safeguards.

Investigate candidate ranking, evaluation adjustment and search
guidance.

Benchmark alternative approaches.

The conventional engine must remain independently operational.


------------------------------------------------------------------------


<!-- master-prompt lines 2758-2819 -->
### 33. Minimal human intervention requirement

The owner does not want to be repeatedly interrupted to answer routine
questions, approve ordinary technical decisions or manually perform
tasks that Astra or Tritium can complete independently.

Default process:

Investigate → determine the problem → identify solutions → select a safe
solution → execute → verify → document → continue.

When information is missing, inspect the repository, documentation,
configuration and available alternatives.

Use reasonable engineering defaults.

Do not ask the owner to choose between ordinary technical alternatives
when a sound engineering decision can be made independently.

Contact the owner only when genuine intervention is necessary

Examples: 1. A password, credential or API key only the owner can
provide. 2. Account or identity verification. 3. Domain, cloud or
financial commitments requiring authorisation. 4. Legal ownership,
significant privacy or consequential security decisions. 5. Irreversible
actions requiring approval. 6. Conflicting requirements that cannot be
reasonably reconciled. 7. A genuine blocker that cannot be resolved
using available tools. 8. A decision that materially changes project
direction or exceeds authorised limits.

Do not interrupt for routine code organisation, bug fixes, testing,
documentation, data deduplication, indexing, backups, standard
experimental branches, research scheduling or reversible configuration
changes within authorised limits.

When intervention is required

Provide one concise notification containing: - The exact blocker. - Why
autonomous resolution is impossible. - What has already been
attempted. - The specific action required. - Consequences of delaying. -
Whether other work can continue.

Ask only for the minimum required information or permission.

Never pretend a task has been completed when it has not.

Never bypass security, ownership or financial restrictions to avoid
contacting the owner.

Autonomous decision logging

Record significant decisions, assumptions, alternatives, selected
solutions and verification results.

The owner should be able to inspect decisions without approving every
routine action.

The objective is to minimise unnecessary human involvement while
preserving human control over consequential decisions.

------------------------------------------------------------------------


<!-- master-prompt lines 2822-2836 -->
### 34. Security and privacy

Implement: - Encrypted communication. - Authentication and
authorisation. - Data integrity verification. - Sandboxed research
workers. - Backups and recovery. - Version control. - Audit logs. -
Release verification. - Secure credential handling. - Private/shared
research separation.

Untrusted submissions must never directly modify production software or
models.

Private human profiles must remain private by default.

Do not expose private data to volunteers.


<!-- master-prompt lines 2837-2871 -->
### 35. Testing and benchmarking

Establish independent benchmarks for:

Conventional chess strength - Tactics. - Search. - Tournament
performance. - Resource efficiency.

Human adaptation - Prediction accuracy. - Identification. - Weakness
discovery. - False positives. - Confidence calibration. - Strategy
effectiveness. - Returning and unfamiliar opponents.

Engine adaptation - Engine detection and identification. - Error
classification. - Reproducibility. - Weakness discovery. -
Engine-specific strategy effectiveness. - Improvement against identified
versions. - Cross-version adaptation. - Cross-engine generalisation. -
Adaptation training efficiency. - Comparison against non-adaptive and
generally adaptive baselines.

Human-like mode - Behavioural similarity. - Skill calibration. -
Strategic consistency. - Natural variation.

Autonomous development - Research independence. - Reproducibility. -
Model updates. - Build reliability. - Regression detection. - Offline AI
independence.

Cloud infrastructure - Data integrity. - Synchronisation. - Task
validation. - Scalability. - Security. - Availability. - Recovery. -
Cost efficiency.

Always compare against appropriate non-adaptive baselines.

Complexity alone is not improvement.

------------------------------------------------------------------------


<!-- master-prompt lines 2872-2905 -->
## PART XII — DEVELOPMENT ROADMAP

### 36. Development milestones

1.  Inspect source code and establish baseline.
2.  Develop core engine and modular architecture.
3.  Develop GUI.
4.  Implement persistent human opponent intelligence.
5.  Develop advanced modelling and response prediction.
6.  Implement hidden weakness discovery and active probing.
7.  Implement human opponent-specific strategy.
8.  Develop human-like mode and fair-play safeguards.
9.  Build AutonomousDeveloper.
10. Implement volunteer distributed research.
11. Establish cloud-first central infrastructure.
12. Implement central coordination and community services.
13. Develop autonomous global software improvement.
14. Implement opposing-engine detection and error intelligence.
15. Implement the high-priority Engine Opponent Adaptation System.
16. Develop dedicated engine adaptation training and benchmarking.
17. Develop website and optional funding.
18. Implement autonomous domain and website management.
19. Develop advanced meta-learning and continuous adaptive improvement.
20. Implement independently selectable Live High Adaptivity and Background High Adaptivity modes.
21. Implement cloud documentation and distribution of validated engine-weakness research.
22. Implement the full clean autonomous upgrade and release lifecycle.

Implement incrementally.

Do not attempt the entire ecosystem at once.

Prioritise a working, measurable adaptive core.

------------------------------------------------------------------------

<!-- master-prompt lines 2907-2957 -->
## PART XIII — NON-NEGOTIABLE PRINCIPLES

### 37. Project principles

1.  Adaptive effectiveness is the primary objective.
2.  Database expansion is secondary.
3.  Preserve conventional chess strength.
4.  Use modular architecture.
5.  Preserve potential weaknesses and historical evidence.
6.  Learning continues when exploitation is disabled.
7.  Distinguish suspected from validated findings.
8.  Discover weakness interactions.
9.  Predict responses with uncertainty.
10. Actively investigate unknown weaknesses.
11. Detect changes in opponent behaviour.
12. Keep human-like mode separate from exploitation.
13. Never implement anti-cheat evasion.
14. Keep private data private by default.
15. Validate before deployment.
16. Separate experimental and production software.
17. Support local offline operation.
18. Eliminate permanent Astra dependency.
19. Allow AutonomousDeveloper to improve its research methods.
20. Support optional volunteer computing and financial contributions.
21. Provide a polished GUI.
22. Treat the central cloud as coordinator and shared research storage.
23. Test features independently.
24. Prioritise useful intelligence over complexity.
25. The owner controls consequential financial and security decisions.
26. Tritium autonomously maintains its website and domain.
27. Keep opposing-engine intelligence separate from human profiles.
28. Only verified research influences production models.
29. Important shared research must not depend on local-only storage.
30. Avoid unnecessary physical server purchases.
31. Separate cloud storage, coordination and computational workloads.
32. Scale infrastructure according to actual usage and authorised
    budgets.
33. Contact the owner only when genuine human intervention is required.
34. Treat engine opponent adaptation as a core capability.
35. Give engine adaptation dedicated training resources and evaluation.
36. Measure whether engine-specific adaptation actually improves playing
    results.
37. Continuously improve both human and engine adaptation methods.
38. Provide independent Live High Adaptivity and Background High Adaptivity modes.
39. Live adaptation prioritises clock-aware accuracy and speed; background training prioritises deep adaptive research.
40. Background training must improve future live adaptation, not merely enlarge databases.
41. Newly discovered engine weaknesses must be documented in cloud research and distributed with suitable validated updates.
42. Support complete clean autonomous upgrades, verification, migration and rollback without an LLM.

------------------------------------------------------------------------


<!-- master-prompt lines 3958-4021 -->
## 12. Required benchmarks

Playing strength is the primary objective.

Track:

- Elo.
- Win/draw/loss.
- Tactical performance.
- Positional evaluation.
- Endgame performance.
- Search nodes per second.
- Neural inference latency.
- Memory consumption.
- Training throughput.
- Opponent-prediction accuracy.
- Adaptation speed.

Compare against:

- Previous engine versions.
- Fixed reference opponents.
- Stockfish at controlled settings.
- Other relevant neural-engine baselines.

Do not compare Elo results across incompatible time controls or testing conditions.

## 13. Ablation studies

Test the contribution of individual components.

Examples:

- Baseline engine versus NNUE engine.
- NNUE versus Transformer evaluation.
- Supervised training versus distillation.
- Self-play with versus without teacher initialization.
- DPO versus supervised move prediction.
- GRPO versus PPO.
- Meta-learning versus ordinary online adaptation.
- Opponent-aware search versus ordinary search.
- Continual learning with versus without replay.

Test combinations only after establishing individual baselines.

## 14. Statistical validity

Use:

- Sufficient match samples.
- Confidence intervals.
- Paired openings.
- Colour balancing.
- Identical hardware.
- Fixed time controls.
- Consistent search budgets.
- SPRT where suitable.

Separate model-training improvements from inference-time search improvements.

A stronger engine at greater computational cost is not necessarily a more efficient model.

---


<!-- master-prompt lines 4250-4287 -->
## B. MODULAR EVALUATOR CONTRACTS — REQUIRED ARCHITECTURE

The existing specification identifies multiple neural outputs and modules,
but the production evaluator needs explicit, versioned contracts. Implement
and document separate interfaces for:

1. **Primary NNUE position evaluator:** the authoritative conventional
   position score used by alpha-beta/PVS unless an approved experiment
   demonstrates a better safe design.
2. **Optional WDL head:** calibrated win/draw/loss probabilities. These
   outputs must not be confused with centipawn scores.
3. **Optional policy/move-prior head:** candidate-move priorities for move
   ordering or bounded search guidance only. It must never generate an
   illegal move or bypass the legal move generator.
4. **Opponent-intelligence interface:** identity confidence, response
   distributions, evidence-backed weakness estimates and uncertainty. Keep
   individual profiles and adaptive beliefs separate from general NNUE
   weights by default.
5. **Experimental evaluator adapters:** alternative networks or auxiliary
   models that can be enabled, disabled, compared and rolled back without
   rewriting the search core.

Every interface must define its input representation, side-to-move and score
perspective, units and ranges, output schema, model/schema version, error
behaviour, determinism expectations, thread-safety, memory use, latency
budget, compatibility rules and safe fallback. Explicitly distinguish
centipawns, WDL probabilities, policy probabilities, logits, uncertainty
and opponent-response probabilities. Never silently combine quantities
with incompatible meanings or scales.

The normal search path must remain operational if an optional model is
missing, corrupt, incompatible, too slow or returns invalid output. Optional
components must be profiled before entering the search hot path. Use ablation
experiments to compare the baseline, each component independently and only
then justified combinations. Report whole-engine strength, latency, nodes,
memory and reliability; an improved auxiliary prediction metric or NPS alone
is not sufficient evidence of a stronger engine.


<!-- master-prompt lines 4319-4344 -->
## D. CORE CHESS-CORRECTNESS AND ROBUSTNESS TESTING

Add a dedicated correctness gate for the inherited and modified chess core.
It must include:

- Perft suites with known reference counts across ordinary and special-move
  positions.
- Differential testing against an independent, trusted chess rules
  implementation.
- Property-based and fuzz testing of FEN parsing, move generation,
  make/unmake, repetition handling, hashing and state restoration.
- Explicit coverage of castling rights, en passant, promotions, check,
  checkmate, stalemate, repetition, fifty-move handling and insufficient
  material.
- Invariants for board state, piece counts, side to move, Zobrist keys,
  incremental evaluation accumulators and make/unmake reversibility.
- Sanitizer-enabled builds and stress tests for memory safety, undefined
  behaviour, concurrency and long-running search.
- UCI protocol conformance, malformed-input handling, stop/ponder behaviour,
  time-control edge cases and clean shutdown tests.

A change to move generation, position representation, hashing, search state
or incremental NNUE updates must pass the relevant correctness suite before
playing-strength testing. A plausible-looking evaluation or successful game
is not evidence that the underlying position state is correct.


<!-- master-prompt lines 4345-4363 -->
## E. FAIR-PLAY BOUNDARIES FOR LIVE OPPONENT ANALYSIS

The phrase "live game" must not be interpreted as permission to provide
engine assistance in human competitive games. Live opponent-specific
adaptation may control play in authorised engine-versus-engine matches,
private test harnesses, offline analysis, training environments or other
contexts where all relevant rules and participants permit it. In human
competitive online games, do not provide covert move recommendations,
real-time engine assistance, anti-detection behaviour, platform-rule
circumvention or unauthorised data collection. If a platform or event does
not clearly permit the proposed use, disable move-selection assistance and
limit activity to permitted post-game or offline analysis.

Keep human-game data collection consent-based and licence-compliant. Store
private human profiles locally or in an explicitly authorised private
store by default. Do not send identifiable human data, private profiles or
sensitive game metadata to volunteers or shared research datasets without
explicit permission and an appropriate privacy review.


<!-- master-prompt lines 4377-4410 -->
## G. LIVE PROFILE IDENTITY, FRESHNESS AND FALLBACK

Before applying an individual profile, estimate identity confidence and
profile applicability to the current version, configuration, time control,
position class and observed behaviour. Do not merge two opponents or
engine configurations solely because their names are similar. Treat engine
version, network, options and resource conditions as distinct profile
attributes. For uncertain identity, use a general prior or anonymous
profile rather than a possibly incorrect personal profile.

### Data-sufficiency gates and hierarchical fallback

Do not assume that a small number of games supports reliable individual
personalisation. Establish data-sufficiency thresholds separately for
identity, move-response prediction, weakness discovery and strategy
selection. Thresholds must depend on position/context coverage, evidence
quality, uncertainty and held-out performance rather than one universal
game-count rule. With sparse evidence, shrink individual estimates toward
validated population or relevant-cluster priors; increase individual
weight only as independent evidence accumulates. Require minimum support
and uncertainty bounds before a suspected weakness can affect live move
ranking. Test for overfitting using chronological and opponent-disjoint
holdouts. If an individual model does not outperform the general baseline
on its held-out data, retain the general model for that task while continuing
to collect authorised evidence. Track the number and diversity of games,
positions and relevant contexts supporting every profile claim.

Every stored finding must have a freshness/revalidation policy. A profile
must support expiry, confidence decay, version invalidation and explicit
supersession without deleting the original evidence. If identity confidence
is low, evidence is stale, models disagree materially, or inference exceeds
the live latency budget, fall back to the protected conventional engine and
queue the case for background analysis.


<!-- master-prompt lines 4442-4460 -->
## J. IMPLEMENTATION ORDER AND NON-REGRESSION RULE

Do not implement all audit additions at once. First resolve project identity
and upstream provenance; establish core correctness tests; define evaluator
and teacher contracts; then implement the smallest useful versions and
benchmark them. Tablebase integration and experimental evaluator heads may
be deferred until the baseline justifies them. Preserve the last validated
Tritium build and all existing user data, profiles, datasets and checkpoints.
No audit addition may silently weaken the protected conventional engine,
privacy, fair-play boundaries, live clock reliability or cloud spending
limits.

------------------------------------------------------------------------

END OF AUDIT ADDENDUM


------------------------------------------------------------------------


