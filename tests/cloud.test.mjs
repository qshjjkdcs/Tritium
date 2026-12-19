import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ObjectStore, SpendCap, OfflineQueue } from '../tools/cloud.mjs';

test('ObjectStore is content-addressed and round-trips', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cloud-'));
  try {
    const s = new ObjectStore(path.join(dir, 'objects'));
    const a = s.put({ x: 1 });
    const b = s.put({ x: 1 });
    const c = s.put({ x: 2 });
    assert.equal(a, b);
    assert.notEqual(a, c);
    assert.deepEqual(s.get(a), { x: 1 });
    assert.equal(s.get('missing'), null);
    assert.equal(s.list().length, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('SpendCap refuses charges beyond the cap and persists the ledger', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cloud-'));
  try {
    const ledger = path.join(dir, 'ledger.json');
    const s = new SpendCap({ capUsd: 10, ledgerPath: ledger });
    assert.equal(s.charge(4, 'a').allowed, true);
    assert.equal(s.charge(7, 'b').allowed, false);
    assert.equal(s.charge(6, 'c').allowed, true);
    assert.equal(s.spent(), 10);
    const s2 = new SpendCap({ capUsd: 10, ledgerPath: ledger });
    assert.equal(s2.spent(), 10);
    assert.equal(s2.charge(1).allowed, false);
    assert.equal(s2.charge(-5).allowed, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('OfflineQueue persists tasks, leases and results across restarts', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cloud-'));
  try {
    const state = path.join(dir, 'queue.json');
    const q = new OfflineQueue(state, { leaseMs: 1000 });
    const id = q.submit({ kind: 'noop', replicas: 1 });
    const leased = q.lease('w1', [], 0);
    assert.equal(leased.id, id);

    const q2 = new OfflineQueue(state, { leaseMs: 1000 });
    assert.equal(q2.summary().leased, 1);
    assert.deepEqual(q2.submitResult('w1', id, { ok: true }, 0), { accepted: true });

    const q3 = new OfflineQueue(state);
    assert.equal(q3.summary().done, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('SpendCap: two local writers cannot exceed the cap (audit #49)', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cloud-'));
  try {
    const ledger = path.join(dir, 'ledger.json');
    const w1 = new SpendCap({ capUsd: 10, ledgerPath: ledger });
    const w2 = new SpendCap({ capUsd: 10, ledgerPath: ledger });
    assert.equal(w1.charge(7, 'a').allowed, true);
    assert.equal(w2.charge(7, 'b').allowed, false);
    assert.equal(w2.spent(), 7);
    assert.equal(w2.charge(3).allowed, true);
    assert.equal(w2.charge(1).allowed, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
