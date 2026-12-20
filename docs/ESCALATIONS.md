# Escalations

Status: `CURRENT` · Owner: DeepSeek

## Active escalations

None.

## Escalation packet template

```text
Title: <one-sentence decision/failure>
Issue: <link, label astra-review [+ blocking]>
Reproduction: <steps, expected vs actual, artefact ids>
Environment: <code/interface/data/model versions>
Evidence: <logs, benchmark traces, smallest example>
Attempted: <alternatives and why they failed/inconclusive>
Question for Astra: <precise question>
Impact: <urgency, blocked work, work that continues, fallback>
```

## Parking / return protocol

Unsolved problems are recorded once in a GitHub Issue with `blocked` +
`parked` labels, mirrored here, with the safe fallback and a return date or
trigger condition. Unrelated work continues. After a return attempt that still
fails, the owner is notified once, concisely.

