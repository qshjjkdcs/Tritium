import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegistry, artifactDigest, register, promote, reject, rollback, history } from '../tools/version_registry.mjs';

test('version registry: candidate -> champion -> rollback', () => {
  const r = createRegistry();
  const a = register(r, { artifacts: [{ name: 'Tritium.exe', sha256: 'aa' }] });
  assert.equal(a, 'v0001');
  assert.equal(r.champion, null);
  promote(r, a);
  assert.equal(r.champion, 'v0001');
  const b = register(r, { parent: a });
  promote(r, b);
  assert.equal(r.champion, 'v0002');
  assert.equal(r.versions[a].status, 'retired');
  assert.equal(r.versions[b].previousChampion, a);
  const back = rollback(r);
  assert.equal(back, a);
  assert.equal(r.champion, a);
  assert.equal(r.versions[b].status, 'rolled-back');
  assert.throws(() => rollback(r));
});

test('version registry: rejected cannot be promoted; digest stable', () => {
  const r = createRegistry();
  const c = register(r);
  reject(r, c);
  assert.throws(() => promote(r, c));
  assert.equal(artifactDigest([{ name: 'a', sha256: '1' }, { name: 'b', sha256: '2' }]),
    artifactDigest([{ name: 'b', sha256: '2' }, { name: 'a', sha256: '1' }]));
  assert.throws(() => register(r, { parent: 'v9999' }));
  assert.deepEqual(history(r), ['v0001']);
});
