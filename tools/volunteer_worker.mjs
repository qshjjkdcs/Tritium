// Tritium volunteer worker (M11 v2): opt-in local worker with a CPU budget.
//
// The worker pulls tasks from a VolunteerCoordinator, executes only
// whitelisted task kinds (never arbitrary commands) and submits results.
// CPU budget: `cores` = how many task loops may run concurrently;
// `percent` = duty-cycle cap (after `busyMs` of work, rest
// busyMs*(100-percent)/percent).
import os from 'node:os';
import { VolunteerCoordinator } from './volunteer.mjs';

export const TASK_KINDS = ['hash-v1', 'noop'];

export class CpuBudget {
  constructor({ cores = 1, percent = 100 } = {}) {
    this.totalCores = Math.max(1, os.cpus().length || 1);
    this.cores = 1;
    this.percent = 100;
    this.set(cores, percent);
  }
  set(cores, percent) {
    this.cores = Math.max(1, Math.min(this.totalCores, Math.floor(Number(cores) || 1)));
    this.percent = Math.max(1, Math.min(100, Math.floor(Number(percent) || 100)));
  }
  concurrency() { return this.cores; }
  restAfter(busyMs) { return Math.round(busyMs * (100 - this.percent) / this.percent); }
  snapshot() {
    return { totalCores: this.totalCores, cores: this.cores, percent: this.percent,
             concurrency: this.concurrency() };
  }
}

export function runWhitelistedTask(task) {
  if (task.kind === 'hash-v1') {
    const iterations = Math.max(1, Math.min(2000000, Number(task.payload?.iterations) || 20000));
    const seed = Number(task.payload?.seed) || 0;
    let h = 2166136261 >>> 0;
    for (let i = 0; i < iterations; i++) {
      h ^= (seed + i) >>> 0;
      h = Math.imul(h, 16777619) >>> 0;
    }
    return { digest: h.toString(16), iterations };
  }
  if (task.kind === 'noop') return { ok: true };
  throw new Error('task kind not whitelisted: ' + task.kind);
}

const delay = ms => new Promise(r => setTimeout(r, ms));

export class VolunteerWorker {
  constructor(coordinator, { workerId = 'local-worker', caps = [], cores = 1, percent = 100 } = {}) {
    this.coordinator = coordinator;
    this.workerId = workerId;
    this.caps = caps;
    this.budget = new CpuBudget({ cores, percent });
    this.running = false;
    this.paused = false;
    this.stats = { leased: 0, completed: 0, errors: 0, restMs: 0 };
    this._loops = [];
    this._generation = 0;
    this._active = 0;
  }

  setBudget(cores, percent) {
    this.budget.set(cores, percent);
    if (this.running) this.restart();
  }

  restart() {
    if (this.running) this._spawnLoops();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this._spawnLoops();
  }

  stop() { this.running = false; }

  pause() { this.paused = true; }
  resume() { this.paused = false; }

  _spawnLoops() {
    this._generation++;
    this._loops = [];
    const n = this.budget.concurrency();
    for (let i = 0; i < n; i++) this._loops.push(this._loop(i, this._generation));
  }

  async _loop(slot, gen) {
    this._active++;
    try {
      while (this.running && gen === this._generation) {
        if (this.paused) { await delay(30); continue; }
        const task = this.coordinator.lease(this.workerId, this.caps);
        if (!task) { await delay(30); continue; }
        this.stats.leased++;
        const t0 = Date.now();
        let result;
        try { result = runWhitelistedTask(task); this.stats.completed++; }
        catch (e) { result = { error: String(e && e.message || e) }; this.stats.errors++; }
        this.coordinator.submitResult(this.workerId, task.id, result);
        const rest = this.budget.restAfter(Date.now() - t0);
        this.stats.restMs += rest;
        if (rest > 0) await delay(rest);
      }
    } finally {
      this._active--;
    }
    return slot;
  }

  snapshot() {
    return { workerId: this.workerId, running: this.running, paused: this.paused,
             budget: this.budget.snapshot(), stats: { ...this.stats } };
  }
}
