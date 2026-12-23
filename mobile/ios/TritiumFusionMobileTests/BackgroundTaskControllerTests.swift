import XCTest

final class BackgroundTaskControllerTests: XCTestCase {
    @MainActor
    func testScheduledCoordinatorWorkRegistersLeasesAndSubmits() async throws {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [MockCoordinatorURLProtocol.self]
        let session = URLSession(configuration: configuration)
        let payload = Data(#"{"schema":"fusion.mobile.positions.v1","positions":["rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"],"depth":4}"#.utf8)
        let lease: [String: Any] = [
            "schema": "fusion.mobile.task.v1", "protocolVersion": "fusion-mobile-v1",
            "taskId": "task-background-1", "kind": "position-eval",
            "leaseId": "lease-background-1", "nonce": "nonce-background-1",
            "signature": "reference",
            "model": ["sha256": String(repeating: "a", count: 64),
                      "url": "https://models.example/base.bin"],
            "payload": ["sha256": MobilePositionEvalPayloadLoader.sha256Hex(payload),
                        "url": "https://data.example/task.json", "bytes": payload.count],
            "limits": ["maxPositions": 200, "maxSeconds": 20, "maxMemoryBytes": 1048576],
            "issuedAt": "2026-12-23T00:00:00.000Z",
            "expiresAt": "2026-12-23T01:00:00.000Z"
        ]
        let leaseData = try JSONSerialization.data(withJSONObject: lease)
        var submitted: [String: Any]?
        MockCoordinatorURLProtocol.handler = { request, body in
            let path = request.url?.path ?? ""
            if path.hasSuffix("/workers/register") {
                return (201, try JSONSerialization.data(withJSONObject:
                    ["workerId": "w-background", "workerToken": "token-background"]))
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
        let suite = "fusion.mobile.tests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defaults.removePersistentDomain(forName: suite)
        defer { defaults.removePersistentDomain(forName: suite) }
        let controller = BackgroundTaskController(
            settingsStore: VolunteerSettingsStore(defaults: defaults), networkSession: session)
        let settings = VolunteerSettings(consentGranted: true, networkConsentGranted: true,
            coordinatorURLString: "https://coordinator.example")
        let success = await controller.runScheduledWork(settings: settings, useCoordinator: true)
        XCTAssertTrue(success)
        let body = try XCTUnwrap(submitted)
        let result = try XCTUnwrap(body["result"] as? [String: Any])
        XCTAssertEqual(result["status"] as? String, "ok")
        XCTAssertEqual(result["taskId"] as? String, "task-background-1")
        XCTAssertEqual(result["workerId"] as? String, "w-background")
    }
}
