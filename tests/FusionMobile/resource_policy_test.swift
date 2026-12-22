import Foundation

func expect(_ condition: Bool, _ message: String) {
    if !condition { fputs("FAIL: \(message)\n", stderr); exit(1) }
}

let ok = MobileResourcePreferences(consent: true, wifiOnly: true, allowCellular: false, chargeOnly: false)
let good = MobileResourceState(thermalState: "nominal", lowPowerMode: false, batteryLevelPct: 80,
    batteryState: "unplugged", memoryPressure: "normal", network: "wifi")

expect(mobileResourceDecision(profile: .eco, state: good, prefs: ok).run, "normal Eco session runs")
expect(mobileResourceDecision(profile: .eco, state: good,
    prefs: MobileResourcePreferences(consent: false)).reason == "consent-required", "consent gate")
expect(mobileResourceDecision(profile: .eco,
    state: MobileResourceState(thermalState: "critical"), prefs: ok).reason == "thermal-critical", "critical thermal")
expect(mobileResourceDecision(profile: .eco,
    state: MobileResourceState(thermalState: "serious"), prefs: ok).reason == "thermal-serious", "serious thermal")
expect(mobileResourceDecision(profile: .eco,
    state: MobileResourceState(lowPowerMode: true), prefs: ok).reason == "low-power-mode", "Low Power Mode")
expect(mobileResourceDecision(profile: .eco,
    state: MobileResourceState(memoryPressure: "critical"), prefs: ok).reason == "memory-critical", "memory pressure")
expect(mobileResourceDecision(profile: .eco,
    state: MobileResourceState(batteryLevelPct: 5), prefs: ok).reason == "battery-low", "battery threshold")
var cellularOk = ok; cellularOk.wifiOnly = false
expect(mobileResourceDecision(profile: .eco,
    state: MobileResourceState(network: "cellular"), prefs: cellularOk).reason == "cellular-disabled", "cellular disabled")
expect(mobileResourceDecision(profile: .eco,
    state: MobileResourceState(network: "none"), prefs: cellularOk).reason == "no-network", "no network")
var chargeOnly = ok; chargeOnly.chargeOnly = true
expect(mobileResourceDecision(profile: .eco, state: good, prefs: chargeOnly).reason == "charge-only", "charge-only")
expect(mobileResourceDecision(profile: .eco,
    state: MobileResourceState(batteryState: "charging"), prefs: chargeOnly).run, "charge-only when charging")
var custom = ok; custom.maxSessionSeconds = 999999
expect(mobileResourceDecision(profile: .custom, state: good, prefs: custom).maxSessionSeconds == 600, "custom clamp")
print("PASS resource policy Swift tests")
