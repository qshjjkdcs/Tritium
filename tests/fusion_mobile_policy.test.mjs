import test from 'node:test';
import assert from 'node:assert/strict';
import { mobileResourceDecision, MOBILE_PROFILES } from '../tools/fusion_mobile_policy.mjs';

const ok = { consent: true, wifiOnly: true, allowCellular: false, chargeOnly: false };
const good = { thermalState: 'nominal', lowPowerMode: false, batteryLevelPct: 80, batteryState: 'unplugged', memoryPressure: 'normal', network: 'wifi' };
test('Eco default exists and mobile policy requires consent', () => {
  assert.equal(MOBILE_PROFILES.eco.default, true);
  assert.equal(mobileResourceDecision('eco', good, ok).run, true);
  assert.equal(mobileResourceDecision('eco', good, { ...ok, consent: false }).reason, 'consent-required');
});
test('thermal, low power, memory, network and battery protections suspend work', () => {
  assert.equal(mobileResourceDecision('eco', { ...good, thermalState: 'critical' }, ok).run, false);
  assert.equal(mobileResourceDecision('eco', { ...good, thermalState: 'serious' }, ok).run, false);
  assert.equal(mobileResourceDecision('eco', { ...good, lowPowerMode: true }, ok).reason, 'low-power-mode');
  assert.equal(mobileResourceDecision('eco', { ...good, memoryPressure: 'critical' }, ok).reason, 'memory-critical');
  assert.equal(mobileResourceDecision('eco', { ...good, batteryLevelPct: 5 }, ok).reason, 'battery-low');
  assert.equal(mobileResourceDecision('eco', { ...good, network: 'cellular' }, { ...ok, wifiOnly: false }).reason, 'cellular-disabled');
  assert.equal(mobileResourceDecision('eco', { ...good, network: 'none' }, { ...ok, wifiOnly: false }).reason, 'no-network');
});
test('charge-only requires charging and custom session is clamped', () => {
  assert.equal(mobileResourceDecision('eco', good, { ...ok, chargeOnly: true }).reason, 'charge-only');
  assert.equal(mobileResourceDecision('eco', { ...good, batteryState: 'charging' }, { ...ok, chargeOnly: true }).run, true);
  assert.equal(mobileResourceDecision('custom', good, { ...ok, maxSessionSeconds: 999999 }).maxSessionSeconds, 600);
});
