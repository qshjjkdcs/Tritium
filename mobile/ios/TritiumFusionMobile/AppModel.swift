import Foundation
import Combine

@MainActor
final class AppModel: ObservableObject {
    @Published var consentGranted = false { didSet { persist() } }
    @Published var isRunning = false
    @Published var profile: ContributionProfile = .eco { didSet { persist() } }
    @Published var wifiOnly = true { didSet { persist() } }
    @Published var cellularAllowed = false { didSet { persist() } }
    @Published var chargeOnly = false { didSet { persist() } }
    @Published var statusText = "Not contributing"
    @Published var lastEvaluation: Int32?
    @Published var lastEvaluatedCount = 0
    @Published var lastTaskError: String?

    static let sampleFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    private let settingsStore: VolunteerSettingsStore

    init(settingsStore: VolunteerSettingsStore = VolunteerSettingsStore()) {
        self.settingsStore = settingsStore
        let saved = settingsStore.load()
        self.consentGranted = saved.consentGranted
        self.profile = saved.profile
        self.wifiOnly = saved.wifiOnly
        self.cellularAllowed = saved.cellularAllowed
        self.chargeOnly = saved.chargeOnly
    }

    private func persist() {
        settingsStore.save(VolunteerSettings(consentGranted: consentGranted, profile: profile,
            wifiOnly: wifiOnly, cellularAllowed: cellularAllowed, chargeOnly: chargeOnly))
    }

    func start() {
        guard consentGranted else { return }
        let preferences = MobileResourcePreferences(consent: true, wifiOnly: false,
            allowCellular: true, chargeOnly: chargeOnly)
        let decision = mobileResourceDecision(profile: profile,
            state: SystemResourceStateProvider.current(), prefs: preferences)
        guard decision.run else {
            statusText = "Paused: \(decision.reason ?? "resource limit")"
            return
        }
        isRunning = true
        lastTaskError = nil
        statusText = "Evaluating sample position (\(profile.title))"
        let work = StaticPositionEvalTask(taskId: "demo-start-position", positions: [Self.sampleFen])
        do {
            let summary = try StaticPositionEvalRunner().run(work)
            lastEvaluation = summary.scores.first
            lastEvaluatedCount = summary.evaluated
            statusText = "Demo complete: evaluated \(summary.evaluated) position"
        } catch {
            lastTaskError = error.localizedDescription
            statusText = "Demo failed: \(error.localizedDescription)"
        }
        isRunning = false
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
