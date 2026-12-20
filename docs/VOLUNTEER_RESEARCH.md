# Volunteer distributed research (M11)

Status: **IN DEVELOPMENT** — v1 coordinator core (`tools/volunteer.mjs`).

## Fishtest-to-Tritium design comparison (short)

**Transfers (adapted, not copied):** central pull-based task queue; opt-in
workers that request one task at a time; expiring leases + heartbeats so
interrupted work is re-assigned; capability-aware scheduling (worker
declares features like `avx2`); idempotent result submission; redundant
validation by independent workers; paired engine testing with balanced
colours/openings; sequential statistics (SPRT) with predeclared hypotheses;
transparent aggregate status; worker version/compatibility checks.

**Needs modification:** Tritium has no distributed server yet — the core is
in-memory and offline; signing/sandboxing and cloud transport come later;
worker results may not modify model weights or promote releases directly.

**Rejected:** any exposure of private opponent profiles or personal data;
volunteer compute granting preferential engine strength or data access;
arbitrary command execution on workers; trust in self-reported hardware
without validation; release promotion based on volunteer results alone.

## v1 implemented — `VolunteerCoordinator` (`tools/volunteer.mjs`)

- `submit({kind, payload, replicas, requires})` → task id (status queued)
- `lease(workerId, caps, now)` → lease a queued task whose `requires` are
  satisfied; a worker is never re-offered a task it already reported on
- `heartbeat(workerId, id, now)` → extend the lease (`leaseMs`)
- `expire(now)` → expired leases return to queued for another worker
- `submitResult(workerId, id, result)` → per-worker idempotent; `replicas`
  distinct agreeing results become **done**; any disagreement → **disputed**
  (further leasing stops); results need a valid lease
- `summary()` → counts by status

Tests: `tests/volunteer.test.mjs` (5 groups: redundant agreement, expiry +
heartbeat, disagreement, idempotency, capability/no-lease).

## Staged prototype plan

1. **v1** coordinator core with leases, heartbeats, redundancy (done).
2. Worker runner with a fixed task-kind whitelist (no arbitrary commands),
   local sandbox, result digest, capability reporting.
3. Persistence, signed task manifests, worker identity/version checks.
4. Cloud transport + dashboard; private data never leaves the trusted side.

## Privacy / fair-play

Voluntary opt-in only. Private opponent profiles are never sent to
volunteers. Contributions grant no data/strength privileges. Results flow to
the trusted coordinator and still pass the normal evaluation gates.

## v2 worker + GUI controls (implemented)

- `tools/volunteer_worker.mjs`: `VolunteerWorker` — pulls tasks from the
  coordinator, runs only whitelisted kinds (`hash-v1`, `noop`), submits
  results. `CpuBudget`: `cores` = concurrent task loops (clamped to the
  machine's core count), `percent` = duty-cycle cap (after busyMs of work it
  rests busyMs*(100-percent)/percent). pause/resume/stop and live setBudget.
- GUI: **Volunteer compute** panel — opt-in consent checkbox (required),
  cores and CPU % inputs, Start / Pause / Resume / Stop / Seed tasks buttons,
  and a live status line (cores, duty %, completed, coordinator counts).
- GUI API: `GET /api/volunteer/status`; `POST /api/volunteer/start`
  (`consent:true` required, 400 otherwise), `stop`, `pause`, `resume`,
  `config`, `seed`.
- Tests: `tests/volunteer_worker.test.mjs` (5), `tests/gui_volunteer.test.mjs`.
- Limits: local in-process coordinator; `hash-v1`/`noop` are prototype
  task kinds (no engine work yet); the duty-cycle approximates CPU share;
  OS process-priority lowering and idle-only detection are not applied yet.
