import XCTest

final class MobilePositionEvalTaskRunnerTests: XCTestCase {
    private let payload = Data(#"{"schema":"fusion.mobile.positions.v1","positions":["rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"],"depth":4}"#.utf8)
    private let credentials = MobileWorkerCredentials(workerId: "w-runner",
                                                       workerToken: "bearer-runner")

    private func makeSession() -> URLSession {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [MockCoordinatorURLProtocol.self]
        return URLSession(configuration: configuration)
    }

    private func lease(payload: Data) throws -> MobileTaskLease {
        let object: [String: Any] = [
            "schema": "fusion.mobile.task.v1",
            "protocolVersion": "fusion-mobile-v1",
            "taskId": "task-runner-1",
            "kind": "position-eval",
            "leaseId": "lease-runner-1",
            "nonce": "nonce-runner-1",
            "signature": "reference",
            "model": ["sha256": String(repeating: "a", count: 64),
                      "url": "https://models.example/base.bin"],
            "payload": ["sha256": MobilePositionEvalPayloadLoader.sha256Hex(payload),
                        "url": "https://data.example/task.json", "bytes": payload.count],
            "limits": ["maxPositions": 200, "maxSeconds": 20, "maxMemoryBytes": 1048576],
            "issuedAt": "2026-12-23T00:00:00.000Z",
            "expiresAt": "2026-12-23T01:00:00.000Z"
        ]
        return try JSONDecoder().decode(MobileTaskLease.self,
            from: JSONSerialization.data(withJSONObject: object))
    }

    private func makeRunner(session: URLSession) throws -> MobilePositionEvalTaskRunner {
        let client = try MobileAPIClient(baseURL: URL(string: "https://coordinator.example")!,
                                         session: session)
        return MobilePositionEvalTaskRunner(client: client,
            payloadLoader: MobilePositionEvalPayloadLoader(session: session),
            now: { Date(timeIntervalSince1970: 1_767_000_000) })
    }

    func testRunsLeasePayloadEngineAndSubmitsResult() async throws {
        let payloadData = payload
        var submitted: [String: Any]?
        MockCoordinatorURLProtocol.handler = { request, body in
            if request.url?.host == "data.example" { return (200, payloadData) }
            if request.url?.path.hasSuffix("/result") == true {
                let data = body ?? Data()
                submitted = try JSONSerialization.jsonObject(with: data) as? [String: Any]
                return (200, try JSONSerialization.data(withJSONObject:
                    ["duplicate": false, "acceptedForValidation": true]))
            }
            return (404, Data())
        }
        let receipt = try await makeRunner(session: makeSession()).run(
            lease: lease(payload: payload), credentials: credentials)
        XCTAssertEqual(receipt.acceptedForValidation, true)
        let body = try XCTUnwrap(submitted)
        let result = try XCTUnwrap(body["result"] as? [String: Any])
        XCTAssertEqual(result["status"] as? String, "ok")
        XCTAssertEqual(result["taskId"] as? String, "task-runner-1")
        XCTAssertEqual(result["workerId"] as? String, "w-runner")
        let metrics = try XCTUnwrap(result["metrics"] as? [String: Any])
        XCTAssertEqual(metrics["positions"] as? Int, 1)
        let encodedBytes = try XCTUnwrap(body["resultBytesBase64"] as? String)
        let bytes = try XCTUnwrap(Data(base64Encoded: encodedBytes))
        XCTAssertEqual(result["resultBytes"] as? Int, bytes.count)
        XCTAssertEqual(result["resultSha256"] as? String,
                       MobilePositionEvalPayloadLoader.sha256Hex(bytes))
        let document = try JSONDecoder().decode(MobilePositionEvalResultDocument.self,
                                                from: bytes)
        XCTAssertEqual(document.taskId, "task-runner-1")
        XCTAssertEqual(document.depth, 4)
        XCTAssertEqual(document.results.first?.staticScore, 55)
        XCTAssertEqual(document.results.first?.bestMove, 1804)
    }

    func testPayloadFailureIsReportedAsFailedResult() async throws {
        let served = payload + Data([0])
        var submitted: [String: Any]?
        MockCoordinatorURLProtocol.handler = { request, body in
            if request.url?.host == "data.example" { return (200, served) }
            if request.url?.path.hasSuffix("/result") == true {
                submitted = try JSONSerialization.jsonObject(with: body ?? Data()) as? [String: Any]
                return (200, try JSONSerialization.data(withJSONObject:
                    ["duplicate": false, "acceptedForValidation": true]))
            }
            return (404, Data())
        }
        _ = try await makeRunner(session: makeSession()).run(
            lease: lease(payload: payload), credentials: credentials)
        let body = try XCTUnwrap(submitted)
        let result = try XCTUnwrap(body["result"] as? [String: Any])
        XCTAssertEqual(result["status"] as? String, "failed")
        XCTAssertTrue((result["error"] as? String)?.contains("size mismatch") == true)
        XCTAssertNil(body["resultBytesBase64"])
        XCTAssertEqual(result["taskId"] as? String, "task-runner-1")
    }
}
