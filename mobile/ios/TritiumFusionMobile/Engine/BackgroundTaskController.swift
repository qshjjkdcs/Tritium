import Foundation
import BackgroundTasks
import UIKit

/// Official BackgroundTasks integration. iOS chooses whether and when to run a
/// submitted processing task; this controller never promises continuous work.
@MainActor
final class BackgroundTaskController {
    static let shared = BackgroundTaskController()
    static let taskIdentifier = "org.tritium.fusionmobile.position-eval"

    private let settingsStore: VolunteerSettingsStore
    private let networkSession: URLSession
    private var registered = false

    init(settingsStore: VolunteerSettingsStore = VolunteerSettingsStore(),
         networkSession: URLSession = .shared) {
        self.settingsStore = settingsStore
        self.networkSession = networkSession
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
        let saved = settingsStore.load()
        guard saved.consentGranted else { return }
        let request = BGProcessingTaskRequest(identifier: Self.taskIdentifier)
        request.requiresNetworkConnectivity = saved.networkConsentGranted
            && !saved.coordinatorURLString.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        request.requiresExternalPower = false
        request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
        do {
            try BGTaskScheduler.shared.submit(request)
        } catch {
            // iOS may reject scheduling based on policy/state; do not fake success.
        }
    }

    private final class CompletionGate {
        private let task: BGProcessingTask
        private let lock = NSLock()
        private var finished = false

        init(_ task: BGProcessingTask) { self.task = task }

        func finish(success: Bool) {
            lock.lock()
            if finished { lock.unlock(); return }
            finished = true
            lock.unlock()
            task.setTaskCompleted(success: success)
        }
    }

    private func handle(_ task: BGTask) {
        guard let processing = task as? BGProcessingTask else {
            task.setTaskCompleted(success: false)
            return
        }
        let saved = settingsStore.load()
        guard saved.consentGranted else {
            processing.setTaskCompleted(success: false)
            return
        }
        let useCoordinator = saved.networkConsentGranted
            && !saved.coordinatorURLString.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        var state = SystemResourceStateProvider.current()
        var preferences = MobileResourcePreferences(consent: true, wifiOnly: saved.wifiOnly,
            allowCellular: saved.cellularAllowed, chargeOnly: saved.chargeOnly)
        if !useCoordinator {
            // The local demo never touches the network, so network policy cannot pause it.
            state.network = "wifi"
            preferences.wifiOnly = false
            preferences.allowCellular = true
        }
        let decision = mobileResourceDecision(profile: saved.profile, state: state, prefs: preferences)
        guard decision.run else {
            processing.setTaskCompleted(success: false)
            return
        }
        scheduleNext()
        let gate = CompletionGate(processing)
        processing.expirationHandler = { gate.finish(success: false) }
        Task { @MainActor in
            let success = await self.runScheduledWork(settings: saved, useCoordinator: useCoordinator)
            gate.finish(success: success)
        }
    }

    /// Performs one bounded background unit. When a coordinator is configured
    /// with network consent, it registers, leases, verifies and submits one
    /// position-eval task; otherwise it runs the local demo evaluation.
    func runScheduledWork(settings saved: VolunteerSettings, useCoordinator: Bool) async -> Bool {
        if useCoordinator {
            guard let url = URL(string: saved.coordinatorURLString
                .trimmingCharacters(in: .whitespacesAndNewlines)) else { return false }
            do {
                let client = try MobileAPIClient(baseURL: url, session: networkSession,
                    taskSigningPublicKeyBase64: saved.taskSigningPublicKeyBase64)
                let deviceKey = UIDevice.current.identifierForVendor?.uuidString ?? UUID().uuidString
                let appVersion = (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString")
                    as? String) ?? "0"
                let registration = MobileRegistration(deviceKey: deviceKey, appVersion: appVersion,
                    capabilities: ["position-eval"], profiles: [saved.profile.rawValue],
                    consent: .init(compute: saved.consentGranted,
                                   network: saved.networkConsentGranted))
                let credentials = try await client.register(registration)
                guard let lease = try await client.leaseNext(credentials: credentials) else {
                    return true
                }
                guard lease.kind == "position-eval" else {
                    let now = Date()
                    let failed = MobileResult.failure(task: lease, workerId: credentials.workerId,
                        error: "unsupported task kind", startedAt: now, finishedAt: now)
                    _ = try await client.submitResult(credentials: credentials,
                        taskId: lease.taskId, result: failed, resultBytes: nil)
                    return true
                }
                let runner = MobilePositionEvalTaskRunner(client: client,
                    payloadLoader: MobilePositionEvalPayloadLoader(session: networkSession))
                _ = try await runner.run(lease: lease, credentials: credentials)
                return true
            } catch {
                return false
            }
        }
        let work = StaticPositionEvalTask(taskId: "background-position-eval",
                                          positions: [AppModel.sampleFen])
        do {
            _ = try StaticPositionEvalRunner().run(work)
            return true
        } catch {
            return false
        }
    }
}
