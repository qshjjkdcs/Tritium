// Platform-neutral resource policy reference for Tritium Fusion Mobile.
// Conservative defaults; actual OS APIs/limits must be wired in the Swift ResourceGovernor.
export const MOBILE_PROFILES = {
  eco: { default: true, concurrency: 1, maxSessionSeconds: 60, minBatteryPct: 30 },
  balanced: { default: false, concurrency: 2, maxSessionSeconds: 300, minBatteryPct: 20 },
  custom: { default: false, concurrency: 2, maxSessionSeconds: 600, minBatteryPct: 20 },
};

export function mobileResourceDecision(profile, state = {}, prefs = {}) {
  const base = MOBILE_PROFILES[profile] || MOBILE_PROFILES.eco;
  const pause = (reason) => ({ run: false, reason, profile: MOBILE_PROFILES[profile] ? profile : 'eco' });
  if (prefs.consent !== true) return pause('consent-required');
  if (state.thermalState === 'critical') return pause('thermal-critical');
  if (state.thermalState === 'serious') return pause('thermal-serious');
  if (state.lowPowerMode === true) return pause('low-power-mode');
  if (prefs.chargeOnly === true && state.batteryState !== 'charging' && state.batteryState !== 'full') return pause('charge-only');
  const battery = typeof state.batteryLevelPct === 'number' ? state.batteryLevelPct : 0;
  if (battery < (typeof prefs.minBatteryPct === 'number' ? prefs.minBatteryPct : base.minBatteryPct)) return pause('battery-low');
  if (state.memoryPressure === 'critical') return pause('memory-critical');
  if (prefs.wifiOnly === true && state.network !== 'wifi') return pause('wifi-only');
  if (state.network === 'cellular' && prefs.allowCellular !== true) return pause('cellular-disabled');
  if (state.network === 'none') return pause('no-network');
  return { run: true, reason: null, profile: MOBILE_PROFILES[profile] ? profile : 'eco', concurrency: base.concurrency,
    maxSessionSeconds: Math.min(base.maxSessionSeconds, Math.max(5, prefs.maxSessionSeconds || base.maxSessionSeconds)) };
}
