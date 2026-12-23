import Foundation
import Combine
import UIKit

@MainActor
final class AppModel: ObservableObject {
    @Published var consentGranted = false { didSet { persist() } }
    @Published var isRunning = false
    @Published var profile: ContributionProfile = .eco { didSet { persist() } }
    @Published var wifiOnly = true { didSet { persist() } }
    @Published var cellularAllowed = false { didSet { persist() } }
    @Published var chargeOnly = false { didSet { persist() } }
    @Published var networkConsentGranted = false { didSet { persist() } }
    @Published var coordinatorURLString = "" { didSet { persist() } }
    @Published var taskSigningPublicKeyBase64 = "" { didSet { persist() } }
    @Published var statusText = "Not contributing"
    @Published var lastEvaluation: Int32?
    @Published var lastEvaluatedCount = 0
    @Published var lastTaskError: String?
    @Published var completedDemoRuns = 0
    @Published var submittedNetworkTaskCount = 0
    @Published var isNetworkRunning = false
    @Published var networkStatusText = "No coordinator configured"
    @Published var lastNetworkTaskId: String?

    static let sampleFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    private let settingsStore: VolunteerSettingsStore
    private let networkSession: URLSession
    private let resourceStateProvider: @MainActor () -> MobileResourceState
    private let credentialStore: any WorkerCredentialStore

    init(settingsStore: VolunteerSettingsStore = VolunteerSettingsStore(),
         networkSession: URLSession = .shared,
         credentialStore: any WorkerCredentialStore = KeychainWorkerCredentialStore(),
         resourceStateProvider: @escaping @MainActor () -> MobileResourceState = {
             SystemResourceStateProvider.current()
         }) {
        self.settingsStore = settingsStore
        self.networkSession = networkSession
        self.credentialStore = credentialStore
        self.resourceStateProvider = resourceStateProvider
        let saved = settingsStore.load()
        self.consentGranted = saved.consentGranted
        self.profile = saved.profile
        self.wifiOnly = saved.wifiOnly
        self.cellularAllowed = saved.cellularAllowed
        self.chargeOnly = saved.chargeOnly
        self.networkConsentGranted = saved.networkConsentGranted
        self.coordinatorURLString = saved.coordinatorURLString
        self.taskSigningPublicKeyBase64 = saved.taskSigningPublicKeyBase64
    }

    private func persist() {
        settingsStore.save(VolunteerSettings(consentGranted: consentGranted, profile: profile,
            wifiOnly: wifiOnly, cellularAllowed: cellularAllowed, chargeOnly: chargeOnly,
            networkConsentGranted: networkConsentGranted,
            coordinatorURLString: coordinatorURLString,
            taskSigningPublicKeyBase64: taskSigningPublicKeyBase64))
    }

    func start() {
        guard consentGranted else { return }
        let preferences = MobileResourcePreferences(consent: true, wifiOnly: false,
            allowCellular: true, chargeOnly: chargeOnly)
        var state = resourceStateProvider()
        state.network = "wifi" // the standalone demo never uses the network
        let decision = mobileResourceDecision(profile: profile,
            state: state, prefs: preferences)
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
            completedDemoRuns += 1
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

    /// One explicit, user-triggered coordinator task. No automatic network
    /// activity happens until both consent flags are enabled.
    func runOneCoordinatorTask() async {
        guard consentGranted, networkConsentGranted else {
            networkStatusText = "Compute and network consent are required."
            return
        }
        guard !isNetworkRunning else { return }
        let preferences = MobileResourcePreferences(consent: true, wifiOnly: wifiOnly,
            allowCellular: cellularAllowed, chargeOnly: chargeOnly)
        let decision = mobileResourceDecision(profile: profile,
            state: resourceStateProvider(), prefs: preferences)
        guard decision.run else {
            networkStatusText = "Paused: \(decision.reason ?? "resource limit")"
            return
        }
        let text = coordinatorURLString.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let url = URL(string: text), !text.isEmpty else {
            networkStatusText = "Enter a valid coordinator URL."
            return
        }
        isNetworkRunning = true
        networkStatusText = "Connecting..."
        defer { isNetworkRunning = false }
        do {
            let client = try MobileAPIClient(baseURL: url, session: networkSession,
                taskSigningPublicKeyBase64: taskSigningPublicKeyBase64)
            let deviceKey = UIDevice.current.identifierForVendor?.uuidString ?? UUID().uuidString
            let appVersion = (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString")
                as? String) ?? "0"
            let registration = MobileRegistration(deviceKey: deviceKey, appVersion: appVersion,
                capabilities: ["position-eval"], profiles: [profile.rawValue],
                consent: .init(compute: consentGranted, network: networkConsentGranted))
            let (credentials, maybeLease) = try await leaseNext(client: client, url: url,
                registration: registration)
            guard let lease = maybeLease else {
                networkStatusText = "Connected — no task available"
                return
            }
            if lease.kind != "position-eval" {
                let now = Date()
                let failed = MobileResult.failure(task: lease, workerId: credentials.workerId,
                    error: "unsupported task kind", startedAt: now, finishedAt: now)
                _ = try await client.submitResult(credentials: credentials,
                    taskId: lease.taskId, result: failed, resultBytes: nil)
                networkStatusText = "Released unsupported task: \(lease.kind)"
                return
            }
            networkStatusText = "Running \(lease.taskId)..."
            let runner = MobilePositionEvalTaskRunner(client: client,
                payloadLoader: MobilePositionEvalPayloadLoader(session: networkSession))
            let receipt = try await runner.run(lease: lease, credentials: credentials)
            lastNetworkTaskId = lease.taskId
            if receipt.acceptedForValidation == true { submittedNetworkTaskCount += 1 }
            networkStatusText = receipt.acceptedForValidation == true
                ? "Submitted \(lease.taskId)"
                : (receipt.reason ?? "Result submitted")
        } catch {
            networkStatusText = "Network task failed: \(error.localizedDescription)"
        }
    }

    private func leaseNext(client: MobileAPIClient, url: URL,
                           registration: MobileRegistration) async throws
        -> (credentials: MobileWorkerCredentials, lease: MobileTaskLease?) {
        var reused = false
        var credentials: MobileWorkerCredentials
        if let saved = credentialStore.load(for: url) {
            credentials = saved
            reused = true
        } else {
            credentials = try await client.register(registration)
            try? credentialStore.save(credentials, for: url)
        }
        do {
            return (credentials, try await client.leaseNext(credentials: credentials))
        } catch let error as MobileAPIClientError {
            guard reused, case .httpStatus(401, _) = error else { throw error }
            credentialStore.delete(for: url)
            credentials = try await client.register(registration)
            try? credentialStore.save(credentials, for: url)
            return (credentials, try await client.leaseNext(credentials: credentials))
        }
    }
}
