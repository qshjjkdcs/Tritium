import test from 'node:test';
import assert from 'node:assert/strict';
import { filterVerified, verifierAgreement } from '../tools/verifier_guided.mjs';

test('verifier-guided: filters approved candidates and measures agreement', () => {
  assert.deepEqual(filterVerified([1, 2, 3, 4], x => x % 2 === 0), [2, 4]);
  assert.deepEqual(filterVerified([1, 2, 3], x => ({ pass: x > 1 })), [2, 3]);
  assert.equal(verifierAgreement([1, 2, 3, 4], x => x % 2 === 0, x => x > 2), 0.5);
  assert.equal(verifierAgreement([], () => true, () => true), 0);
});
