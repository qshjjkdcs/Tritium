# Live Latency and Resource Budgets

Status: `DRAFT (Phase 0)` · Owner: DeepSeek · Review: Astra

## 1. Objective

Make live/background resource isolation enforceable, not a scheduling
preference. Reserve CPU, memory and time for live search, clock handling and
profile retrieval.

## 2. Targets

- Profile lookup, feature extraction, prediction and total adaptive overhead
  each get configurable service-level targets (median + p95 + p99) at each
  supported time control.
- Background training, teacher analysis, volunteer tasks, cloud sync and
  website services throttle or pause when they threaten live latency, thermal
  limits, memory pressure or clock reliability.
- If a live budget is exceeded or confidence is inadequate, fall back to the
  protected conventional search path and log the case.

## 3. Status

**NOT STARTED.** Concrete numbers are set in Phase 1 by measuring the imported
baseline (NPS, eval latency, memory) before any adaptive feature is added.

