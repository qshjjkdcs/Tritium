import Foundation

struct MobileResourceState {
    var thermalState = "nominal" // nominal | fair | serious | critical
    var lowPowerMode = false
    var batteryLevelPct = 100.0
    var batteryState = "unplugged" // unplugged | charging | full
    var memoryPressure = "normal" // normal | warning | critical
    var network = "wifi" // wifi | cellular | none
}

struct MobileResourcePreferences {
    var consent = false
    var wifiOnly = true
    var allowCellular = false
    var chargeOnly = false
    var minBatteryPct: Double? = nil
    var maxSessionSeconds: Int? = nil
}

struct MobileResourceDecision: Equatable {
    let run: Bool
    let reason: String?
    let concurrency: Int
    let maxSessionSeconds: Int
}

func mobileResourceDecision(profile: ContributionProfile, state: MobileResourceState,
                            prefs: MobileResourcePreferences) -> MobileResourceDecision {
    let defaults: (Int, Int, Double)
    switch profile {
    case .eco: defaults = (1, 60, 30)
    case .balanced: defaults = (2, 300, 20)
    case .custom: defaults = (2, 600, 20)
    }
    let pause: (String) -> MobileResourceDecision = { reason in
        MobileResourceDecision(run: false, reason: reason, concurrency: 0, maxSessionSeconds: 0)
    }
    if !prefs.consent { return pause("consent-required") }
    if state.thermalState == "critical" { return pause("thermal-critical") }
    if state.thermalState == "serious" { return pause("thermal-serious") }
    if state.lowPowerMode { return pause("low-power-mode") }
    if prefs.chargeOnly && state.batteryState != "charging" && state.batteryState != "full" {
        return pause("charge-only")
    }
    if state.batteryLevelPct < (prefs.minBatteryPct ?? defaults.2) { return pause("battery-low") }
    if state.memoryPressure == "critical" { return pause("memory-critical") }
    if prefs.wifiOnly && state.network != "wifi" { return pause("wifi-only") }
    if state.network == "cellular" && !prefs.allowCellular { return pause("cellular-disabled") }
    if state.network == "none" { return pause("no-network") }
    return MobileResourceDecision(run: true, reason: nil, concurrency: defaults.0,
        maxSessionSeconds: min(defaults.1, max(5, prefs.maxSessionSeconds ?? defaults.1)))
}
