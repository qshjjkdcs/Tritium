import XCTest

final class InMemoryWorkerCredentialStore: WorkerCredentialStore {
    var values: [String: MobileWorkerCredentials] = [:]

    func load(for coordinator: URL) -> MobileWorkerCredentials? {
        values[coordinator.absoluteString]
    }

    func save(_ credentials: MobileWorkerCredentials, for coordinator: URL) throws {
        values[coordinator.absoluteString] = credentials
    }

    func delete(for coordinator: URL) {
        values.removeValue(forKey: coordinator.absoluteString)
    }
}

final class AppModelTests: XCTestCase {
    @MainActor
    private func makeModel() -> AppModel {
        let suite = "fusion.mobile.tests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defaults.removePersistentDomain(forName: suite)
        return AppModel(settingsStore: VolunteerSettingsStore(defaults: defaults))
    }

    @MainActor
    func testStartRunsStandaloneDemoEvaluation() {
        let model = makeModel()
        model.consentGranted = true
        model.start()
        XCTAssertEqual(model.lastEvaluation, 55)
        XCTAssertEqual(model.lastEvaluatedCount, 1)
        XCTAssertFalse(model.isRunning)
        XCTAssertNil(model.lastTaskError)
        XCTAssertEqual(model.completedDemoRuns, 1)
        XCTAssertEqual(model.statusText, "Demo complete: evaluated 1 position")
    }

    @MainActor
    func testStartWithoutConsentDoesNothing() {
        let model = makeModel()
        model.start()
        XCTAssertNil(model.lastEvaluation)
        XCTAssertFalse(model.isRunning)
        XCTAssertEqual(model.statusText, "Not contributing")
    }

    @MainActor
    func testVolunteerSettingsPersistAcrossAppModelRecreation() {
        let suite = "fusion.mobile.tests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defaults.removePersistentDomain(forName: suite)
        defer { defaults.removePersistentDomain(forName: suite) }
        let store = VolunteerSettingsStore(defaults: defaults)
        let first = AppModel(settingsStore: store)
        first.consentGranted = true
        first.profile = .balanced
        first.wifiOnly = false
        first.cellularAllowed = true
        first.chargeOnly = true
        first.networkConsentGranted = true
        first.coordinatorURLString = "https://coordinator.example"
        first.taskSigningPublicKeyBase64 = "cGlubmVkLXB1YmxpYy1rZXk"
        let restored = AppModel(settingsStore: store)
        XCTAssertTrue(restored.consentGranted)
        XCTAssertEqual(restored.profile, .balanced)
        XCTAssertFalse(restored.wifiOnly)
        XCTAssertTrue(restored.cellularAllowed)
        XCTAssertTrue(restored.chargeOnly)
        XCTAssertTrue(restored.networkConsentGranted)
        XCTAssertEqual(restored.coordinatorURLString, "https://coordinator.example")
        XCTAssertEqual(restored.taskSigningPublicKeyBase64, "cGlubmVkLXB1YmxpYy1rZXk")
    }

    @MainActor
    func testNetworkTaskIsGatedByNetworkConsent() async {
        let model = makeModel()
        model.consentGranted = true
        model.coordinatorURLString = "https://coordinator.example"
        await model.runOneCoordinatorTask()
        XCTAssertEqual(model.networkStatusText, "Compute and network consent are required.")
        XCTAssertFalse(model.isNetworkRunning)
        XCTAssertNil(model.lastNetworkTaskId)
    }

    func testLegacySettingsWithoutCoordinatorFieldsStillDecode() throws {
        let legacy = Data(#"{"consentGranted":true,"profile":"balanced","wifiOnly":false,"cellularAllowed":true,"chargeOnly":true}"#.utf8)
        let decoded = try JSONDecoder().decode(VolunteerSettings.self, from: legacy)
        XCTAssertTrue(decoded.consentGranted)
        XCTAssertEqual(decoded.profile, .balanced)
        XCTAssertFalse(decoded.networkConsentGranted)
        XCTAssertEqual(decoded.coordinatorURLString, "")
        XCTAssertEqual(decoded.taskSigningPublicKeyBase64, "")
    }

    @MainActor
    func testRunOneCoordinatorTaskRegistersLeasesAndSubmits() async throws {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [MockCoordinatorURLProtocol.self]
        let session = URLSession(configuration: configuration)
        let suite = "fusion.mobile.tests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defaults.removePersistentDomain(forName: suite)
        defer { defaults.removePersistentDomain(forName: suite) }
        let goodState = MobileResourceState(thermalState: "nominal",
            batteryLevelPct: 100, batteryState: "charging",
            memoryPressure: "normal", network: "wifi")
        let model = AppModel(settingsStore: VolunteerSettingsStore(defaults: defaults),
                             networkSession: session,
                             credentialStore: InMemoryWorkerCredentialStore(),
                             resourceStateProvider: { goodState })
        model.consentGranted = true
        model.networkConsentGranted = true
        model.coordinatorURLString = "https://coordinator.example"

        let payload = Data(#"{"schema":"fusion.mobile.positions.v1","positions":["rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"],"depth":4}"#.utf8)
        let leaseObject: [String: Any] = [
            "schema": "fusion.mobile.task.v1", "protocolVersion": "fusion-mobile-v1",
            "taskId": "task-model-1", "kind": "position-eval",
            "leaseId": "lease-model-1", "nonce": "nonce-model-1", "signature": "reference",
            "model": ["sha256": String(repeating: "a", count: 64),
                      "url": "https://models.example/base.bin"],
            "payload": ["sha256": MobilePositionEvalPayloadLoader.sha256Hex(payload),
                        "url": "https://data.example/task.json", "bytes": payload.count],
            "limits": ["maxPositions": 200, "maxSeconds": 20, "maxMemoryBytes": 1048576],
            "issuedAt": "2026-12-23T00:00:00.000Z",
            "expiresAt": "2026-12-23T01:00:00.000Z"
        ]
        let leaseData = try JSONSerialization.data(withJSONObject: leaseObject)
        var submitted: [String: Any]?
        MockCoordinatorURLProtocol.handler = { request, body in
            let path = request.url?.path ?? ""
            if path.hasSuffix("/workers/register") {
                return (201, try JSONSerialization.data(withJSONObject:
                    ["workerId": "w-model", "workerToken": "token-model"]))
            }
            if path.hasSuffix("/tasks/next") { return (200, leaseData) }
            if request.url?.host == "data.example" { return (200, payload) }
            if path.hasSuffix("/result") {
                submitted = try JSONSerialization.jsonObject(with: body ?? Data()) as? [String: Any]
                return (200, try JSONSerialization.data(withJSONObject:
                    ["duplicate": false, "acceptedForValidation": true]))
            }
            return (404, Data())
        }
        await model.runOneCoordinatorTask()
        XCTAssertFalse(model.isNetworkRunning)
        XCTAssertEqual(model.lastNetworkTaskId, "task-model-1")
        XCTAssertEqual(model.submittedNetworkTaskCount, 1)
        XCTAssertEqual(model.networkStatusText, "Submitted task-model-1")
        let body = try XCTUnwrap(submitted)
        let result = try XCTUnwrap(body["result"] as? [String: Any])
        XCTAssertEqual(result["status"] as? String, "ok")
        XCTAssertEqual(result["taskId"] as? String, "task-model-1")
        XCTAssertNotNil(body["resultBytesBase64"] as? String)
    }

    @MainActor
    func testNetworkTaskRespectsLowPowerMode() async {
        let suite = "fusion.mobile.tests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defaults.removePersistentDomain(forName: suite)
        defer { defaults.removePersistentDomain(forName: suite) }
        let model = AppModel(settingsStore: VolunteerSettingsStore(defaults: defaults),
                             resourceStateProvider: {
            MobileResourceState(lowPowerMode: true, batteryState: "charging", network: "wifi")
        })
        model.consentGranted = true
        model.networkConsentGranted = true
        model.coordinatorURLString = "https://coordinator.example"
        await model.runOneCoordinatorTask()
        XCTAssertEqual(model.networkStatusText, "Paused: low-power-mode")
        XCTAssertFalse(model.isNetworkRunning)
        XCTAssertNil(model.lastNetworkTaskId)
    }

    @MainActor
    func testRunOneCoordinatorTaskReusesStoredCredentials() async throws {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [MockCoordinatorURLProtocol.self]
        let session = URLSession(configuration: configuration)
        let suite = "fusion.mobile.tests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defaults.removePersistentDomain(forName: suite)
        defer { defaults.removePersistentDomain(forName: suite) }
        let credentials = MobileWorkerCredentials(workerId: "w-stored",
                                                  workerToken: "token-stored")
        let store = InMemoryWorkerCredentialStore()
        let url = URL(string: "https://coordinator.example")!
        try store.save(credentials, for: url)
        let payload = Data(#"{"schema":"fusion.mobile.positions.v1","positions":["rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"],"depth":4}"#.utf8)
        let lease: [String: Any] = [
            "schema": "fusion.mobile.task.v1", "protocolVersion": "fusion-mobile-v1",
            "taskId": "task-worker-1", "kind": "position-eval",
            "leaseId": "lease-worker-1", "nonce": "nonce-worker-1", "signature": "reference",
            "model": ["sha256": String(repeating: "a", count: 64),
                      "url": "https://models.example/base.bin"],
            "payload": ["sha256": MobilePositionEvalPayloadLoader.sha256Hex(payload),
                        "url": "https://data.example/task.json", "bytes": payload.count],
            "limits": ["maxPositions": 200, "maxSeconds": 20, "maxMemoryBytes": 1048576],
            "issuedAt": "2026-12-23T00:00:00.000Z",
            "expiresAt": "2026-12-23T01:00:00.000Z"
        ]
        let leaseData = try JSONSerialization.data(withJSONObject: lease)
        var registerCalled = false
        MockCoordinatorURLProtocol.handler = { request, body in
            let path = request.url?.path ?? ""
            if path.hasSuffix("/workers/register") {
                registerCalled = true
                return (500, Data())
            }
            if path.hasSuffix("/tasks/next") { return (200, leaseData) }
            if request.url?.host == "data.example" { return (200, payload) }
            if path.hasSuffix("/result") {
                return (200, try JSONSerialization.data(withJSONObject:
                    ["duplicate": false, "acceptedForValidation": true]))
            }
            return (404, Data())
        }
        let state = MobileResourceState(thermalState: "nominal", batteryLevelPct: 100,
            batteryState: "charging", memoryPressure: "normal", network: "wifi")
        let model = AppModel(settingsStore: VolunteerSettingsStore(defaults: defaults),
                             networkSession: session, credentialStore: store,
                             resourceStateProvider: { state })
        model.consentGranted = true
        model.networkConsentGranted = true
        model.coordinatorURLString = "https://coordinator.example"
        await model.runOneCoordinatorTask()
        XCTAssertFalse(registerCalled)
        XCTAssertEqual(model.networkStatusText, "Submitted task-worker-1")
        XCTAssertEqual(model.lastNetworkTaskId, "task-worker-1")
    }
}
