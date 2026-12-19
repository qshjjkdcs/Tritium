# Agent Communication (DeepSeek ↔ Astra)

Status: `CURRENT` · Owner: DeepSeek · Review: Astra

## 1. Agreed method

- **GitHub is the source of truth.** All decisions, escalations and evidence
  are recorded in the repository.
- DeepSeek escalates to Astra via a GitHub Issue carrying the `astra-review`
  label (add `blocking` when work is blocked), linked to an entry in
  `ESCALATIONS.md` and to the relevant branch/PR/logs.
- Astra replies on the same issue / PR review.
- No agent may claim Astra has received, reviewed, or is continuously
  monitoring an escalation unless the GitHub record (or a separately
  configured and verified channel) confirms it. There is currently **no**
  direct agent-messaging or webhook channel.

## 2. Escalation packet (required)

1. One-sentence decision or failure requiring help.
2. Reproduction steps, expected vs actual, artefact/immutable identifiers.
3. Code/interface/data/model versions and environment.
4. Evidence, logs, benchmark traces, smallest useful example.
5. Alternatives tried and why each failed / was inconclusive.
6. The precise question Astra must answer.
7. Impact, urgency, what is blocked, what continues, proposed fallback.

## 3. Escalation criteria

DeepSeek escalates only after inspecting relevant code/docs/tests/logs,
attempting reasonable alternatives, and continuing unrelated work. Astra is
not contacted for routine engineering, ordinary bugs, data processing,
experiments, training, benchmarks or releases.

## 4. Failure fallback

If the channel is unavailable, DeepSeek records the failure and relies on the
GitHub escalation record; work continues on unrelated items.

