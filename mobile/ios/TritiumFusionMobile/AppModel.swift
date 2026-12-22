import Foundation
import Combine

@MainActor
final class AppModel: ObservableObject {
    @Published var consentGranted = false
    @Published var isRunning = false
    @Published var profile: ContributionProfile = .eco
    @Published var wifiOnly = true
    @Published var cellularAllowed = false
    @Published var chargeOnly = false
    @Published var statusText = "Not contributing"

    func start() {
        guard consentGranted else { return }
        isRunning = true
        statusText = "Starting \(profile.title) session"
    }

    func pause() {
        isRunning = false
        statusText = "Paused by you"
    }

    func stop() {
        isRunning = false
        statusText = "Stopped by you"
    }
}
