import Foundation
import UIKit

/// Reads only officially available device state. There is no public exact
/// temperature API; thermalState is used rather than claiming a temperature.
@MainActor
enum SystemResourceStateProvider {
    static func current() -> MobileResourceState {
        var state = MobileResourceState()
        switch ProcessInfo.processInfo.thermalState {
        case .nominal: state.thermalState = "nominal"
        case .fair: state.thermalState = "fair"
        case .serious: state.thermalState = "serious"
        case .critical: state.thermalState = "critical"
        @unknown default: state.thermalState = "serious"
        }
        state.lowPowerMode = ProcessInfo.processInfo.isLowPowerModeEnabled

        let device = UIDevice.current
        if !device.isBatteryMonitoringEnabled {
            device.isBatteryMonitoringEnabled = true
        }
        if device.batteryLevel >= 0 {
            state.batteryLevelPct = Double(device.batteryLevel) * 100.0
        } else {
            // Unknown battery level must not be treated as low battery.
            state.batteryLevelPct = 100.0
        }
        switch device.batteryState {
        case .charging: state.batteryState = "charging"
        case .full: state.batteryState = "full"
        case .unplugged: state.batteryState = "unplugged"
        case .unknown: state.batteryState = "unplugged"
        @unknown default: state.batteryState = "unplugged"
        }
        // iOS has no public memory-pressure query compatible with this target;
        // keep normal until a tested provider is added. No local network is used
        // by the preview task, so its network gate is intentionally not applied.
        state.memoryPressure = "normal"
        state.network = "wifi"
        return state
    }
}
