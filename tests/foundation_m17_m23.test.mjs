import test from 'node:test';
import assert from 'node:assert/strict';
import { eloFromScore, eloDiff, sprt } from '../tools/bench_stats.mjs';
import { UcbBandit } from '../tools/meta_learning.mjs';
import { HighAdaptivityController } from '../tools/modes.mjs';
import { createPackage, verifyPackage, incrementalUpdate } from '../tools/weakness_packages.mjs';
import { LifecycleLedger } from '../tools/release.mjs';

test('M17: Elo from score and SPRT decisions', () => {
  assert.ok(Math.abs(eloFromScore(0.5)) < 1e-12);
  assert.ok(Math.abs(eloFromScore(0.75) - 190.85) < 0.01);
  assert.equal(eloDiff({ wins: 0, losses: 0, draws: 0 }), null);
  assert.equal(sprt({ wins: 0, losses: 0, draws: 0 }).decision, 'continue');
  const win = sprt({ wins: 500, losses: 100, draws: 100 });
  assert.equal(win.decision, 'accept-h1');
  assert.ok(win.llr >= win.upper);
  const lose = sprt({ wins: 100, losses: 500, draws: 100 });
  assert.equal(lose.decision, 'accept-h0');
});

test('M20: UCB bandit tries arms once then prefers the better one', () => {
  const b = new UcbBandit(['a', 'b']);
  assert.equal(b.select(), 'a');
  b.update('a', 0.2);
  assert.equal(b.select(), 'b');
  b.update('b', 0.9);
  for (let i = 0; i < 20; i++) { const s = b.select(); b.update(s, s === 'b' ? 0.9 : 0.2); }
  assert.equal(b.select(), 'b');
});

test('M21: evidence gate for live, combined CPU budget enforced', () => {
  const c = new HighAdaptivityController({ validated: false });
  assert.throws(() => c.enableLive(), /evidence gate/);
  c.enableBackground();
  assert.equal(c.usage(), 20);

  const v = new HighAdaptivityController({ validated: true });
  v.enableLive();
  v.enableBackground();
  assert.equal(v.usage(), 50);

  const tight = new HighAdaptivityController({ validated: true, liveBudget: 30, backgroundBudget: 20, totalBudget: 40 });
  tight.enableLive();
  assert.throws(() => tight.enableBackground(), /combined CPU budget/);
});

test('M22: hashed weakness packages, tamper check and incremental update', () => {
  const p = createPackage({ version: '1.0.0', weaknesses: [{ id: 'w1' }, { id: 'w2' }] });
  assert.equal(verifyPackage(p), true);
  assert.equal(verifyPackage({ ...p, version: '9' }), false);
  assert.deepEqual(incrementalUpdate(p, { weaknesses: [{ id: 'w2' }, { id: 'w3' }] }),
                   { added: ['w3'], removed: ['w1'], changed: [], unchanged: ['w2'] });
});

test('M23: install / upgrade / rollback lifecycle ledger', () => {
  const l = new LifecycleLedger();
  assert.throws(() => l.upgrade('1.1.0'), /not installed/);
  assert.equal(l.install('1.0.0'), '1.0.0');
  assert.throws(() => l.install('1.0.0'), /already installed/);
  assert.equal(l.upgrade('1.1.0'), '1.1.0');
  assert.equal(l.rollback(), '1.0.0');
  assert.throws(() => l.rollback(), /no upgrade/);
});

test('audit #49 fixes: background-first budget, changed same-ID, repeated rollback', () => {
  const c = new HighAdaptivityController({ validated: true, liveBudget: 30, backgroundBudget: 20, totalBudget: 40 });
  c.enableBackground();
  assert.throws(() => c.enableLive(), /combined CPU budget/);

  const p = createPackage({ version: '1', weaknesses: [{ id: 'w1', loss: 10 }] });
  assert.deepEqual(incrementalUpdate(p, { weaknesses: [{ id: 'w1', loss: 20 }] }).changed, ['w1']);

  const l = new LifecycleLedger();
  l.install('1.0.0');
  l.upgrade('1.1.0');
  assert.equal(l.rollback(), '1.0.0');
  assert.throws(() => l.rollback(), /no upgrade to roll back/);
});
