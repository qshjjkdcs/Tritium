import test from 'node:test';
import assert from 'node:assert/strict';
import { ADVANCED_FLAGS, flagEnabled, envName, enabledFlags } from '../tools/feature_flags.mjs';

test('advanced training techniques are flagged off by default, env can enable', () => {
  assert.ok(Object.values(ADVANCED_FLAGS).every(v => v === false));
  assert.equal(flagEnabled('auxiliaryObjectives', {}), false);
  assert.equal(envName('auxiliaryObjectives'), 'TRITIUM_FLAG_AUXILIARY_OBJECTIVES');
  assert.equal(flagEnabled('auxiliaryObjectives', { TRITIUM_FLAG_AUXILIARY_OBJECTIVES: '1' }), true);
  assert.equal(flagEnabled('auxiliaryObjectives', { TRITIUM_FLAG_AUXILIARY_OBJECTIVES: '0' }), false);
  assert.throws(() => flagEnabled('nope', {}));
  assert.equal(enabledFlags({ TRITIUM_FLAG_ACTIVE_LEARNING: 'true' }).activeLearning, true);
});
