# DEUTERIUM — Adaptive Human Chess Training Plugin
## Supplementary Development Prompt for DeepSeek and ChatGPT

### 1. Primary objective

Develop an optional, independently installable chess training plugin named **Deuterium** for the Tritium chess engine.

Deuterium must specialize in three fundamental capabilities:

- Highly accurate human chess game analysis.
- Continuous individual player modelling and adaptation.
- Intelligent restriction and release of Tritium's chess intelligence.

Its primary objective is to maximize genuine, long-term human chess improvement rather than maximize its own competitive playing strength.

Deuterium should strive to become substantially more capable than Tritium's standard analysis mode at understanding human gameplay, diagnosing weaknesses and providing personalized educational guidance.

### 2. Optional plugin architecture

Deuterium must function as a genuine optional plugin rather than a mandatory component of Tritium.

Requirements:

- Simple installation, activation, deactivation and uninstallation.
- No requirement for users to manually modify source code.
- Independent plugin versioning and updates.
- Clearly documented and stable communication interfaces with Tritium.
- Automatic compatibility and dependency checks.
- Separate model weights, configuration files and player profiles.
- Independent training and development infrastructure where appropriate.
- No unnecessary computational overhead when disabled.
- No degradation of Tritium's competitive playing strength.
- Graceful recovery from plugin failures.
- Compatibility with future Tritium releases wherever technically feasible.
- Simple installation and configuration through Tritium's future graphical interface, if available.

Tritium must remain fully functional without Deuterium installed.

Any modifications to Tritium Core should be limited to necessary, reusable plugin interfaces.

### 3. Specialized game-analysis intelligence

Game analysis must be one of Deuterium's highest development and training priorities.

Deuterium must be explicitly trained to analyse human chess games more accurately, comprehensively and efficiently than conventional evaluation-based analysis systems.

Develop capabilities to identify:

- Tactical mistakes and missed opportunities.
- Positional inaccuracies.
- Strategic misunderstandings.
- Incorrect long-term plans.
- Weak opening decisions.
- Endgame knowledge deficiencies.
- Poor calculation habits.
- Recurring decision-making patterns.
- Unnecessary sacrifices.
- Missed defensive resources.
- Time-management mistakes.
- Critical turning points.
- Good decisions that deserve reinforcement.
- Mistakes that are particularly relevant to the individual player's development.

Deuterium must analyse entire games and relationships between decisions rather than treating every position as an isolated event.

It should identify earlier decisions that contributed to later mistakes.

For example, when a player loses material on move 25, Deuterium should investigate whether earlier positional or strategic decisions contributed to that outcome.

Distinguish verified chess facts from inferred explanations of human behaviour. Do not claim certainty about a player's thought process without sufficient evidence.

### 4. Specialized game-analysis training

Develop dedicated training objectives and, where appropriate, specialized neural network heads for game analysis.

Train Deuterium using:

- Human chess games across a broad range of skill levels.
- Expert-annotated games with appropriate licensing.
- High-quality teacher-engine evaluations.
- Historical games containing instructive mistakes.
- Tactical and positional concept datasets.
- Opening and endgame datasets.
- Counterfactual move sequences.
- Human move probability distributions.
- Consenting players' historical training games.
- Verified examples of effective chess explanations.

Investigate the following learning objectives:

- Critical position identification.
- Mistake classification.
- Mistake severity estimation.
- Strategic concept recognition.
- Human move prediction.
- Alternative move ranking.
- Long-term consequence prediction.
- Recurring weakness identification.
- Educational relevance prediction.
- Explanation accuracy.
- Analysis uncertainty estimation.

Train Deuterium to distinguish between objectively inferior moves and practically reasonable human decisions.

Its analysis must account for the player's current skill level, available thinking time and position complexity.

### 5. Advanced analysis architecture

Investigate a modular analysis architecture containing:

- Full-game analysis model.
- Human move prediction model.
- Tactical recognition module.
- Positional and strategic recognition module.
- Mistake diagnosis module.
- Critical position ranking module.
- Individual player modelling module.
- Educational explanation module.
- Analysis confidence estimation module.
- Knowledge-gating controller.

These components may share neural representations and computational resources where beneficial.

Investigate multi-task learning, attention mechanisms, lightweight sequence models and specialized neural network heads.

Begin with computationally efficient implementations before introducing larger or more complex models.

### 6. Multi-engine analysis and verification

Allow Deuterium to utilize Tritium's unrestricted chess intelligence internally.

Where appropriate, also investigate using strong external teacher engines, including Stockfish, Leela Chess Zero and Obsidian.

Implement mechanisms for:

- Comparing teacher-engine evaluations.
- Detecting disagreement between engines.
- Allocating deeper analysis to uncertain positions.
- Validating tactical and strategic explanations.
- Ranking alternative moves.
- Identifying practically challenging positions.
- Verifying generated chess variations.
- Detecting unreliable or misleading analysis.

Do not blindly assume that a teacher engine's preferred move is always the most educational recommendation.

Use endgame tablebases where applicable.

### 7. Dynamic knowledge restriction and release

Develop an intelligent knowledge-gating mechanism that allows Deuterium to restrict the vast majority of Tritium's advanced chess capabilities when appropriate.

The system must:

- Dynamically regulate demonstrated strategic complexity.
- Restrict concepts substantially beyond the player's current understanding.
- Gradually introduce more advanced knowledge.
- Temporarily withdraw advanced concepts when appropriate.
- Independently regulate different categories of chess knowledge.
- Continuously adapt knowledge exposure during and between games.
- Avoid overwhelming the player.
- Preserve Tritium's unrestricted underlying intelligence.
- Allow unrestricted analysis when explicitly requested.

Knowledge gating must primarily operate through move selection, strategic filtering, search control and explanation complexity.

Do not permanently delete knowledge from Tritium's neural networks.

### 8. Individual player modelling

Develop a persistent, multidimensional model of each consenting player.

Assess and continuously update:

- Estimated playing strength.
- Opening knowledge.
- Tactical awareness.
- Positional understanding.
- Calculation ability.
- Endgame proficiency.
- Pawn structure understanding.
- King safety awareness.
- Strategic planning.
- Blunder prevention.
- Time management.
- Playing tendencies.
- Recurring weaknesses.
- Learning speed.
- Knowledge retention.
- Responsiveness to different teaching methods.

Maintain uncertainty estimates for individual skill assessments.

Distinguish temporary mistakes from persistent weaknesses.

Do not rely exclusively on Elo.

### 9. Real-time adaptive gameplay

During training games, Deuterium must continuously:

- Analyse the player's decisions.
- Update the individual player model.
- Predict likely future moves and mistakes.
- Adjust playing strength.
- Regulate strategic complexity.
- Generate educationally valuable positions.
- Create opportunities to practise weak skills.
- Reinforce previously learned concepts.
- Increase difficulty when mastery is demonstrated.
- Reduce unnecessary difficulty when the player struggles.

Avoid arbitrary blunders, excessively predictable behaviour and unrealistic move selection.

Difficulty adjustments should be gradual and evidence-based.

The long-term objective is increasingly precise individual adaptation.

### 10. Human move prediction

Develop a specialized human move prediction component.

Investigate and take inspiration from:

- Maia Chess and its successors.
- Skill-conditioned neural networks.
- Individual player embeddings.
- Human move probability distributions.
- Personalized neural policy networks.
- Few-shot player adaptation.
- Tritium's existing opponent modelling infrastructure.

Maintain a clear distinction between competitive opponent exploitation and educational human adaptation.

### 11. Personalized curriculum generation

Automatically develop and continuously refine an individual chess curriculum.

The curriculum must:

- Prioritize the most educationally significant weaknesses.
- Identify prerequisite concepts.
- Generate personalized tactical exercises.
- Generate positional and endgame exercises.
- Revisit previously taught concepts through spaced repetition.
- Adapt to individual learning speed.
- Detect stagnation.
- Test knowledge retention.
- Test whether acquired knowledge transfers to unfamiliar positions.
- Gradually reduce assistance as independent competence improves.

Use specialized game-analysis results as the primary foundation for curriculum generation.

### 12. Adaptive coaching and post-game analysis

Provide optional personalized coaching during and after permitted training games.

Implement:

- Progressive hints.
- Detailed mistake explanations.
- Alternative move suggestions.
- Strategic explanations.
- Critical position reconstruction.
- Interactive mistake replay.
- Personalized follow-up exercises.
- Long-term progress reports.
- Analysis of recurring weaknesses across multiple games.
- Adjustable explanation depth.
- Comparisons between previous and current performance.

Post-game reports should prioritize the most important learning opportunities instead of overwhelming the player with every minor inaccuracy.

All chess advice must be validated against legal positions and reliable analysis.

### 13. Core training techniques

Investigate and implement the following where technically appropriate:

- Supervised learning from human games.
- Multi-task learning.
- Bayesian knowledge tracing.
- Dynamic difficulty adjustment.
- Personalized curriculum learning.
- Human move prediction.
- Continual learning.
- Spaced repetition.
- Active learning.
- Knowledge distillation.
- Transfer learning.
- Individual player embeddings.
- Prioritized experience replay.
- Adaptive loss weighting.
- Contrastive learning.
- Counterfactual learning.
- Uncertainty estimation.
- Knowledge retention modelling.
- Catastrophic forgetting prevention.
- Sequence-based game analysis.
- Multi-teacher learning.

Reuse existing Tritium training infrastructure wherever practical.

### 14. Advanced experimental training techniques

Investigate:

- Meta-learning for rapid individual adaptation.
- Few-shot player modelling.
- Contextual bandits for teaching strategy selection.
- Reinforcement learning optimized for human improvement.
- Hierarchical reinforcement learning.
- Multi-objective learning.
- Adaptive neural network routing.
- Automated teaching strategy discovery.
- Population-based training.
- Multi-fidelity hyperparameter optimization.
- Long-term learning outcome prediction.
- Personalized knowledge-gating policy networks.
- Automated analysis strategy optimization.
- Neural models for identifying relationships between mistakes across entire games.

Treat advanced techniques as experimental until controlled testing demonstrates genuine benefits.

Do not allow experimental features to delay essential development milestones.

### 15. Autonomous improvement

Deuterium should progressively develop the ability to improve its own analysis and educational effectiveness.

Implement mechanisms for:

- Learning from consenting players' games.
- Updating individual player profiles.
- Improving mistake recognition.
- Improving game-analysis accuracy.
- Refining educational explanations.
- Improving human move prediction.
- Discovering more effective teaching strategies.
- Refining knowledge-gating policies.
- Automatically training candidate models.
- Validating candidate improvements.
- Promoting verified improvements.
- Rejecting unsuccessful modifications.
- Rolling back problematic updates.

Maintain compatibility with future external improvements from development agents.

Autonomous updates must operate within established computational budgets, permissions and validation requirements.

### 16. Training and analysis efficiency

Apply Tritium's existing training acceleration requirements to Deuterium wherever relevant.

Prioritize:

- Sample-efficient learning.
- Intelligent dataset selection.
- Adaptive analysis depth.
- Incremental model updates.
- Lightweight individual adaptation.
- Asynchronous training pipelines.
- Cached engine evaluations.
- Efficient neural network inference.
- Knowledge distillation.
- Shared training infrastructure.
- Batched position analysis.
- Selective deep analysis of critical positions.

Avoid spending substantial computing resources on straightforward positions when they offer limited educational value.

Notify Evan if additional cloud computing resources become necessary.

Provide estimated costs, expected benefits and lower-cost alternatives.

Do not automatically purchase additional computing resources.

### 17. Evaluation and benchmarking

Deuterium must not be evaluated primarily by its own Elo.

Evaluate its game-analysis capabilities using:

- Mistake identification accuracy.
- Mistake classification accuracy.
- Critical position detection accuracy.
- Strategic concept recognition accuracy.
- Human move prediction accuracy.
- Explanation correctness.
- Analysis consistency.
- Analysis speed.
- Computational efficiency.
- Agreement with qualified human chess coaches.
- Accuracy of recurring weakness identification.
- Confidence calibration.

Evaluate educational effectiveness using:

- Independent human playing strength improvement.
- Reduction in recurring mistakes.
- Knowledge retention.
- Improvement in previously weak chess skills.
- Transfer of learned concepts to unfamiliar positions.
- Difficulty calibration accuracy.
- Adaptation speed.
- Player-reported usefulness.

Compare Deuterium against:

- Tritium's standard analysis mode.
- Conventional fixed-difficulty engines.
- Existing non-adaptive chess training systems.
- Human-oriented chess models where appropriate.

Use held-out games, players and positions to prevent training-data leakage.

Evaluate genuine improvement through independent games and assessments without Deuterium's assistance.

Do not mistake increased win rates against deliberately weakened opposition for genuine player improvement.

### 18. Player privacy and control

- Store individual player profiles privately by default.
- Obtain appropriate consent before collecting personal training data.
- Allow players to inspect, export, reset and delete their profiles.
- Allow players to disable personalization.
- Separate personal adaptation data from public training datasets.
- Respect dataset licences and applicable privacy requirements.
- Avoid optimizing for excessive engagement or dependency.
- Restrict live coaching to permitted training environments.

### 19. Development roadmap

**Phase 1 — Plugin foundation**

Implement the optional plugin architecture, installation system, communication interfaces and compatibility checks.

**Phase 2 — Specialized game analysis**

Implement full-game analysis, mistake classification, critical position identification and teacher-engine verification.

**Phase 3 — Individual adaptation**

Implement persistent player profiles, knowledge gating and dynamic difficulty adjustment.

**Phase 4 — Educational intelligence**

Implement personalized curricula, adaptive coaching, exercises and detailed post-game reports.

**Phase 5 — Neural human modelling**

Implement specialized neural analysis models, human move prediction and personalized adaptation networks.

**Phase 6 — Continuous learning**

Implement automated training, validation, knowledge retention and personalized model improvement.

**Phase 7 — Advanced autonomous optimization**

Investigate experimental learning techniques and autonomous improvements to analysis and teaching strategies.

### 20. Agent development requirements

DeepSeek shall remain the primary implementation agent. ChatGPT shall retain its existing architectural consultation and quality-control responsibilities.

Both agents must:

- Inspect the existing repository before implementing new features.
- Avoid duplicate implementations.
- Preserve existing Tritium functionality.
- Maintain compatibility with existing master prompts.
- Avoid unnecessarily interrupting current milestones.
- Document architectural decisions and experimental results.
- Clearly distinguish implemented, tested, planned and experimental features.
- Group non-urgent requests requiring Evan's intervention according to the existing development workflow.
- Continuously investigate improvements to Deuterium's architecture, training efficiency, analysis accuracy and educational effectiveness.

### 21. Long-term vision

Deuterium should ultimately become a highly specialized, continuously improving human chess analysis and training plugin.

It should understand not only which moves a player makes, but also the chess concepts they appear to understand, the recurring weaknesses they demonstrate and which educational interventions produce genuine improvement.

Its defining capabilities should be:

- Exceptional human-oriented chess game analysis.
- Highly accurate individual player modelling.
- Intelligent and reversible restriction of Tritium's chess intelligence.
- Continuous personalized adaptation.
- Autonomous improvement of analysis and teaching capabilities.
- Simple optional installation and removal.

Treat near-optimal adaptation and superior human-oriented analysis as long-term research objectives rather than guaranteed capabilities.

**Tritium learns how to defeat opponents.**

**Deuterium learns how to understand and improve them.**