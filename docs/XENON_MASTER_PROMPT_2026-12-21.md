# XENON — Competitive Performance Enhancement Plugin
## Supplementary Development Prompt for DeepSeek and ChatGPT

### 1. Primary objective

Develop an optional competitive performance enhancement plugin named **Xenon** for the Tritium chess engine.

Xenon must temporarily maximize Tritium's effective competitive playing strength by intelligently coordinating its existing search, evaluation, opponent modelling and computational resource management capabilities.

Its primary purpose is to provide short-duration performance enhancements during critical positions, important matches and engine-versus-engine competitions.

All performance improvements must be achieved legitimately, transparently and in full compliance with applicable competition rules.

Prioritize genuine competitive strength over reported search depth, hardware utilization or architectural complexity.

### 2. Optional plugin architecture

Xenon must:

- Be independently installable, configurable, updateable and removable.
- Require no manual source-code modifications from ordinary users.
- Function as a lightweight extension of Boron.
- Maintain compatibility with Tritium's existing NNUE hybrid architecture.
- Reuse existing competitive subsystems wherever possible.
- Avoid unnecessary independent neural networks.
- Introduce negligible overhead when disabled.
- Support automatic activation and deactivation.
- Provide reliable fallback behaviour.
- Maintain independent versioning and compatibility checks.

Tritium must remain fully functional without Xenon installed.

### 3. Operating modes

Implement three initial operating modes.

**Normal Mode**

Tritium operates using its standard competitive configuration.

**Xenon Boost Mode**

Temporarily increases computational intensity and activates additional validated capabilities during critical positions.

**Xenon Maximum Mode**

Uses the strongest validated combination of competitive capabilities within the permitted hardware, memory, time and tournament restrictions.

Maximum Mode may remain available throughout a configurable match or competition period, provided the applicable rules permit it.

No mode may override fair-play restrictions.

### 4. Intelligent performance bursts

Develop an adaptive computation controller capable of identifying when additional computational effort is likely to produce meaningful competitive benefits.

Investigate:

- Critical position recognition.
- Search instability detection.
- Evaluation uncertainty estimation.
- Tactical complexity prediction.
- Opponent-specific difficulty prediction.
- Diminishing computational returns.
- Expected value of additional search.
- Dynamic search budget allocation.
- Adaptive burst duration.
- Automatic performance de-escalation.

Xenon should concentrate computational resources on positions where additional effort is most likely to improve the game's outcome.

Do not indiscriminately increase computational intensity throughout every game.

### 5. Coordination with Protium

Temporarily enhance Protium's search and tactical capabilities through:

- Increased selective search depth.
- Enhanced tactical verification.
- Additional principal variation verification.
- More thorough examination of promising alternatives.
- Improved detection of overlooked defensive resources.
- Adaptive search extensions.
- Conditional alternative search methods.
- Enhanced search uncertainty resolution.
- Selective independent re-search.

All additional searches must operate within the permitted time and computational budgets.

Avoid redundant calculations and unnecessary search duplication.

### 6. Coordination with Helium

Temporarily enhance Helium's opponent intelligence through:

- Increased opponent move prediction accuracy.
- More detailed analysis of observed opponent tendencies.
- Enhanced recognition of systematic evaluation weaknesses.
- Rapid individual opponent adaptation.
- Improved prediction of likely responses.
- Conditional retrieval of relevant historical experience.
- Increased scrutiny of opponent-specific strategic opportunities.

Opponent modelling must use only information permitted by the competition.

Never access an opponent's private memory, internal search data, processes, files or unauthorized information.

Opponent-specific decisions must remain subject to objective chess verification.

### 7. Coordination with Beryllium

Temporarily enhance Beryllium's evaluation capabilities through:

- Conditional activation of stronger validated evaluators.
- Increased evaluation precision.
- Selective activation of specialized neural network heads.
- Enhanced positional and strategic analysis.
- More thorough endgame evaluation.
- Additional verification of uncertain evaluations.
- Improved recognition of complex material imbalances.
- Enhanced evaluation of positional sacrifices.

Larger or more computationally expensive evaluators must only be activated when their expected benefits justify their search-speed costs.

Opening intelligence and tablebase access must comply with tournament restrictions.

### 8. Coordination with Boron

Boron shall remain the primary computational resource coordinator.

Xenon must extend Boron's capabilities without creating conflicting resource-management systems.

Implement:

- Dynamic redistribution of permitted computational resources.
- Intelligent thinking-time allocation.
- Conditional subsystem activation.
- Shared cache coordination.
- Prevention of redundant calculations.
- CPU and GPU workload balancing.
- Memory-budget enforcement.
- Search-budget enforcement.
- Thermal and hardware stability monitoring.
- Reliable time-forfeit prevention.

Xenon must never override organizer-imposed hardware or resource limits.

Do not bypass hardware safety limits or automatically apply unsafe overclocking settings.

### 9. Specialized Xenon training

Argon shall train and optimize Xenon's performance-enhancement policies outside competitive games.

Investigate:

- Reinforcement learning for burst activation.
- Meta-learning for opponent-specific adaptation.
- Contextual bandits for configuration selection.
- Multi-objective learning.
- Adaptive computation.
- Population-based training.
- Knowledge distillation.
- Targeted self-play.
- Prioritized experience replay.
- Active learning.
- Uncertainty estimation.
- Multi-fidelity optimization.
- Automated activation-policy discovery.
- Computational cost prediction.

Train Xenon to predict:

- When additional computation is beneficial.
- Which subsystem should receive additional resources.
- How much additional computation is justified.
- Which configuration is most effective.
- When diminishing returns begin.
- When normal operation should resume.

Optimize the actual competitive value of performance bursts rather than their frequency or intensity.

### 10. Autonomous improvement

Xenon must progressively improve through Tritium's existing autonomous training infrastructure.

Implement mechanisms for:

- Collection of relevant performance data.
- Identification of ineffective boost strategies.
- Automated discovery of improved configurations.
- Specialized training dataset generation.
- Automated candidate testing.
- Cross-subsystem optimization.
- Regression detection.
- Verified checkpoint promotion.
- Automatic rollback.
- Long-term performance tracking.

Argon must continuously investigate ways to improve Xenon's effectiveness and computational efficiency.

Do not perform unauthorized model updates during competitions.

### 11. Mandatory fair-play requirements

Fair play is a non-negotiable architectural requirement.

Xenon must comply with the official rules of every competition in which Tritium participates.

Under no circumstances may Xenon:

- Exceed organizer-imposed hardware limits.
- Exceed permitted CPU, GPU, thread or memory allocations.
- Circumvent official time controls.
- Manipulate clocks or tournament management software.
- Access unauthorized cloud computing resources.
- Receive unauthorized external computational assistance.
- Receive assistance from external AI agents during games.
- Communicate with external engines or services when prohibited.
- Access an opponent's internal search information.
- Interfere with an opponent's processes or performance.
- Access hidden tournament opening information.
- Use prohibited opening books or tablebases.
- Perform unauthorized pondering.
- Retain prohibited information between games.
- Perform unauthorized between-round preparation.
- Modify engine weights, executable code or configurations when prohibited.
- Conceal prohibited functionality from tournament organizers.
- Detect tournament monitoring for the purpose of circumventing restrictions.
- Misrepresent benchmark results or resource consumption.

Xenon must not be used to provide prohibited assistance in human chess competitions.

Competitive strength must always originate from legitimate engine intelligence operating within authorized resources.

### 12. Tournament compliance system

Implement configurable, auditable tournament-compliance profiles.

Each profile must support restrictions on:

- CPU cores and threads.
- GPU access.
- Memory and hash allocation.
- External communication.
- Opening books.
- Tablebases.
- Pondering.
- Persistent opponent profiles.
- Between-game learning.
- Model updates.
- Plugin activation.
- Permitted configuration changes.

Before competition entry, validate the selected profile against the organizer's published rules.

If a rule is ambiguous, disable the affected capability until clarification is obtained.

If Xenon itself is prohibited, disable it entirely.

Tournament-compliance restrictions must take precedence over all performance objectives.

Provide transparent configuration manifests and audit logs that organizers can inspect where appropriate.

### 13. Performance benchmarking

Evaluate Xenon against standard Tritium under equivalent competitive conditions.

Implement:

- Equal-hardware testing.
- Equal-memory testing.
- Equal-time-control testing.
- Short and long time-control testing.
- Paired opening tests.
- Individual capability ablation studies.
- Combined subsystem interaction studies.
- Sequential probability ratio testing where appropriate.
- Elo confidence intervals.
- Testing against multiple strong engines.
- Testing against previously unseen opponents.
- Independent validation.
- Tournament-compliance testing.

Measure:

- Actual Elo improvement.
- Win, draw and loss rates.
- Search speed.
- Effective search depth.
- Tactical accuracy.
- Evaluation accuracy.
- Time-management reliability.
- Computational overhead.
- Performance burst effectiveness.
- Memory consumption.
- Hardware utilization.
- Thermal stability.
- Competitive strength per computational unit.

Clearly distinguish improvements achieved through better algorithms from improvements achieved through additional permitted computing resources.

Never present additional hardware as an algorithmic improvement.

Do not enable Xenon by default until controlled testing demonstrates genuine competitive benefits.

### 14. Stability and automatic deactivation

Xenon must automatically reduce or deactivate its performance-enhancement capabilities when:

- Additional computation is unlikely to provide meaningful benefits.
- Remaining thinking time becomes insufficient.
- Computational limits are approached.
- Hardware stability is threatened.
- Thermal limits are approached.
- A subsystem becomes unreliable.
- A tournament restriction prohibits continued operation.
- Normal operation is predicted to be more effective.

Maintain a reliable fallback to Tritium's standard competitive configuration.

Prioritize legal moves, reliable operation and time-control compliance over aggressive performance enhancement.

### 15. Development roadmap

**Phase 1 — Foundation**

Develop the optional plugin architecture, Boron integration, operating modes and mandatory compliance controls.

**Phase 2 — Intelligent activation**

Implement critical position recognition, adaptive performance bursts and automatic deactivation.

**Phase 3 — Subsystem coordination**

Integrate enhanced Protium, Helium and Beryllium capabilities.

**Phase 4 — Specialized training**

Train lightweight activation policies and computational allocation models.

**Phase 5 — Competitive validation**

Conduct controlled engine-versus-engine testing, statistical validation and tournament-compliance testing.

**Phase 6 — Autonomous optimization**

Allow Argon to continuously improve validated Xenon capabilities.

Advanced techniques must remain experimental until they demonstrate genuine competitive benefits.

### 16. Computational budget management

Apply Tritium's existing Training Acceleration Prompt wherever relevant.

Prioritize:

- Elo improvement per computational unit.
- Sample-efficient training.
- Lightweight activation policies.
- Shared neural representations.
- Cached evaluations.
- Sparse activation.
- Efficient native implementations.
- Adaptive training budgets.

Notify Evan if additional cloud computing resources are genuinely necessary.

Provide estimated costs, expected benefits and lower-cost alternatives.

Do not automatically purchase additional resources.

### 17. Agent responsibilities

DeepSeek shall remain the primary development and implementation agent.

ChatGPT shall retain its existing architectural consultation and quality-control responsibilities.

Both agents must:

- Inspect existing implementations before adding functionality.
- Avoid duplicating Boron or Argon.
- Preserve completed work.
- Maintain compatibility with existing master prompts.
- Avoid unnecessarily interrupting current milestones.
- Document architectural decisions.
- Report genuine experimental results and limitations.
- Clearly distinguish implemented, validated and experimental features.
- Continuously investigate improvements to Xenon's architecture and training effectiveness.

### 18. Long-term objective

Xenon should evolve into a highly intelligent, computationally efficient and continuously improving competitive performance enhancement plugin.

Its defining capability should be the temporary, intelligent concentration of Tritium's available chess intelligence and authorized computational resources when they are most valuable.

Xenon must strive to deliver substantial competitive improvements without compromising stability, transparency or fair play.

Drastic performance improvements remain a research objective rather than a guaranteed outcome.

**Competitive excellence must be earned through superior intelligence, not unfair advantages.**

Fair play takes absolute precedence over winning.