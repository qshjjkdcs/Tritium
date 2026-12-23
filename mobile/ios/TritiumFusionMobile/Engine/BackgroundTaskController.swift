import Foundation
import BackgroundTasks

/// Official BackgroundTasks integration. iOS chooses whether and when to run a
/// submitted processing task; this controller never promises continuous work.
@MainActor
final class BackgroundTaskController {
    static let shared = BackgroundTaskController()
    static let taskIdentifier = "org.tritium.fusionmobile.position-eval"

    private let settingsStore: VolunteerSettingsStore
    private var registered = false

    init(settingsStore: VolunteerSettingsStore = VolunteerSettingsStore()) {
        self.settingsStore = settingsStore
    }

    /// Call once during app startup. Registration is idempotent.
    func register() {
        guard !registered else { return }
        registered = true
        BGTaskScheduler.shared.register(forTaskWithIdentifier: Self.taskIdentifier, using: nil) { task in
            Task { @MainActor in self.handle(task) }
        }
    }

    /// Only volunteers with persisted consent can schedule background processing.
    func scheduleNext() {
        guard settingsStore.load().consentGranted else { return }
        let request = BGProcessingTaskRequest(identifier: Self.taskIdentifier)
        request.requiresNetworkConnectivity = false
        request.requiresExternalPower = false
        request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
        do {
            try BGTaskScheduler.shared.submit(request)
        } catch {
            // iOS may reject scheduling based on policy/state; do not fake success.
        }
    }

    private func handle(_ task: BGTask) {
        guard let processing = task as? BGProcessingTask else {
            task.setTaskCompleted(success: false)
            return
        }
        guard settingsStore.load().consentGranted else {
            processing.setTaskCompleted(success: false)
            return
        }
        let saved = settingsStore.load()
        let preferences = MobileResourcePreferences(consent: true, wifiOnly: false,
            allowCellular: true, chargeOnly: saved.chargeOnly)
        let decision = mobileResourceDecision(profile: saved.profile,
            state: SystemResourceStateProvider.current(), prefs: preferences)
        guard decision.run else {
            processing.setTaskCompleted(success: false)
            return
        }
        scheduleNext()
        processing.expirationHandler = {
            processing.setTaskCompleted(success: false)
        }
        let work = StaticPositionEvalTask(taskId: "background-position-eval",
                                          positions: [AppModel.sampleFen])
        do {
            _ = try StaticPositionEvalRunner().run(work)
            processing.setTaskCompleted(success: true)
        } catch {
            processing.setTaskCompleted(success: false)
        }
    }
}
