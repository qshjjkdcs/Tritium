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
    @Published var lastEvaluation: Int32?
    @Published var lastEvaluatedCount = 0
    @Published var lastTaskError: String?

    static let sampleFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"

    func start() {
        guard consentGranted else { return }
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
