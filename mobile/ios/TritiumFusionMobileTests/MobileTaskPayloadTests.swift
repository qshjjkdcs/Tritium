import XCTest

final class MobileTaskPayloadTests: XCTestCase {
    private func makeSession() -> URLSession {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [MockCoordinatorURLProtocol.self]
        return URLSession(configuration: configuration)
    }

    private func lease(payload: Data, sha256: String? = nil,
                       limits: [String: Any] = ["maxPositions": 200,
                                                "maxSeconds": 20,
                                                "maxMemoryBytes": 1048576])
        throws -> MobileTaskLease {
        let object: [String: Any] = [
            "schema": "fusion.mobile.task.v1",
            "protocolVersion": "fusion-mobile-v1",
            "taskId": "task-payload-1",
            "kind": "position-eval",
            "leaseId": "lease-1",
            "nonce": "nonce-1",
            "signature": "reference",
            "model": ["sha256": String(repeating: "a", count: 64),
                      "url": "https://models.example/base.bin"],
            "payload": ["sha256": sha256 ?? MobilePositionEvalPayloadLoader.sha256Hex(payload),
                        "url": "https://data.example/task.json", "bytes": payload.count],
            "limits": limits,
            "issuedAt": "2026-12-23T00:00:00.000Z",
            "expiresAt": "2026-12-23T01:00:00.000Z"
        ]
        return try JSONDecoder().decode(MobileTaskLease.self,
            from: JSONSerialization.data(withJSONObject: object))
    }

    func testLoadsVerifiedPositionEvalPayload() async throws {
        let payload = Data(#"{"schema":"fusion.mobile.positions.v1","positions":["rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"],"depth":4}"#.utf8)
        var requestedURL: URL?
        MockCoordinatorURLProtocol.handler = { request, _ in
            requestedURL = request.url
            return (200, payload)
        }
        let loader = MobilePositionEvalPayloadLoader(session: makeSession())
        let work = try await loader.load(lease: lease(payload: payload))
        XCTAssertEqual(work.schema, "fusion.mobile.positions.v1")
        XCTAssertEqual(work.positions.count, 1)
        XCTAssertEqual(work.depth, 4)
        XCTAssertEqual(requestedURL?.host, "data.example")
    }

    func testRejectsHashAndSizeMismatch() async throws {
        let payload = Data(#"{"schema":"fusion.mobile.positions.v1","positions":["rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"],"depth":4}"#.utf8)
        MockCoordinatorURLProtocol.handler = { _, _ in (200, payload) }
        let loader = MobilePositionEvalPayloadLoader(session: makeSession())
        do {
            _ = try await loader.load(lease: lease(payload: payload,
                                                   sha256: String(repeating: "0", count: 64)))
            XCTFail("hash mismatch must be rejected")
        } catch let error as MobilePayloadError {
            XCTAssertEqual(error, .hashMismatch)
        }

        MockCoordinatorURLProtocol.handler = { _, _ in (200, payload + Data([0])) }
        do {
            _ = try await loader.load(lease: lease(payload: payload))
            XCTFail("size mismatch must be rejected")
        } catch let error as MobilePayloadError {
            guard case .sizeMismatch = error else { return XCTFail("unexpected error \(error)") }
        }
    }

    func testRejectsInvalidWorkAndLimits() async throws {
        let invalid = Data(#"{"schema":"fusion.mobile.positions.v1","positions":["not a fen"],"depth":4}"#.utf8)
        MockCoordinatorURLProtocol.handler = { _, _ in (200, invalid) }
        let loader = MobilePositionEvalPayloadLoader(session: makeSession())
        do {
            _ = try await loader.load(lease: lease(payload: invalid))
            XCTFail("invalid FEN must be rejected")
        } catch let error as MobilePayloadError {
            guard case .invalidWork = error else { return XCTFail("unexpected error \(error)") }
        }

        let many = Data(#"{"schema":"fusion.mobile.positions.v1","positions":["a","b"],"depth":4}"#.utf8)
        let tinyLimits: [String: Any] = ["maxPositions": 1, "maxSeconds": 20,
                                        "maxMemoryBytes": 1048576]
        MockCoordinatorURLProtocol.handler = { _, _ in (200, many) }
        do {
            _ = try await loader.load(lease: lease(payload: many, limits: tinyLimits))
            XCTFail("position count beyond maxPositions must be rejected")
        } catch let error as MobilePayloadError {
            guard case .invalidWork = error else { return XCTFail("unexpected error \(error)") }
        }

        let badDepth = Data(#"{"schema":"fusion.mobile.positions.v1","positions":["rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"],"depth":21}"#.utf8)
        let work = try JSONDecoder().decode(MobilePositionEvalWork.self, from: badDepth)
        XCTAssertEqual(work.validationError(limits: MobileTaskLimits(maxPositions: 200,
            maxSeconds: 20, maxMemoryBytes: 1048576)), "depth out of range")
    }
}
