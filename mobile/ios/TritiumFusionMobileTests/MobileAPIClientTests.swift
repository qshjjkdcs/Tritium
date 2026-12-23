import XCTest

final class MockCoordinatorURLProtocol: URLProtocol {
    static var handler: ((URLRequest, Data?) throws -> (Int, Data))?

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        guard let handler = Self.handler else {
            client?.urlProtocol(self, didFailWithError: URLError(.resourceUnavailable))
            return
        }
        do {
            let (status, data) = try handler(request, bodyData())
            let response = HTTPURLResponse(url: request.url!, statusCode: status,
                                           httpVersion: nil, headerFields: nil)!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            if !data.isEmpty { client?.urlProtocol(self, didLoad: data) }
            client?.urlProtocolDidFinishLoading(self)
        } catch {
            client?.urlProtocol(self, didFailWithError: error)
        }
    }

    override func stopLoading() {}

    private func bodyData() -> Data? {
        if let body = request.httpBody { return body }
        guard let stream = request.httpBodyStream else { return nil }
        stream.open()
        defer { stream.close() }
        var data = Data()
        var buffer = [UInt8](repeating: 0, count: 4096)
        while true {
            let count = stream.read(&buffer, maxLength: buffer.count)
            if count > 0 {
                data.append(buffer, count: count)
            } else {
                break
            }
        }
        return data
    }
}

final class MobileAPIClientTests: XCTestCase {
    private let credentials = MobileWorkerCredentials(workerId: "w-test", workerToken: "bearer-test")

    private func makeClient() throws -> MobileAPIClient {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [MockCoordinatorURLProtocol.self]
        let session = URLSession(configuration: configuration)
        return try MobileAPIClient(baseURL: URL(string: "https://coordinator.example")!,
                                   session: session)
    }

    private func json(_ object: Any) throws -> Data {
        try JSONSerialization.data(withJSONObject: object)
    }

    private func taskData(kind: String = "position-eval",
                          protocolVersion: String = "fusion-mobile-v1") throws -> Data {
        try json([
            "schema": "fusion.mobile.task.v1",
            "protocolVersion": protocolVersion,
            "taskId": "task-1",
            "kind": kind,
            "leaseId": "lease-1",
            "nonce": "nonce-1",
            "signature": "REFERENCE-NOT-PRODUCTION-SIGNATURE",
            "model": ["sha256": String(repeating: "a", count: 64),
                      "url": "https://models.example/base.bin"],
            "payload": ["sha256": String(repeating: "b", count: 64),
                        "url": "https://data.example/work.json", "bytes": 123],
            "limits": ["maxPositions": 200, "maxSeconds": 20, "maxMemoryBytes": 1048576],
            "issuedAt": "2026-12-23T00:00:00.000Z",
            "expiresAt": "2026-12-23T01:00:00.000Z"
        ])
    }

    func testRegisterSendsContractAndDecodesCredentials() async throws {
        var captured: URLRequest?
        var capturedBody: Data?
        MockCoordinatorURLProtocol.handler = { request, body in
            captured = request
            capturedBody = body
            return (201, try JSONSerialization.data(withJSONObject:
                ["workerId": "w-test", "workerToken": "bearer-test"]))
        }
        let client = try makeClient()
        let registration = MobileRegistration(deviceKey: "device-key", appVersion: "0.1.0",
            capabilities: ["position-eval"], profiles: ["eco"],
            consent: .init(compute: true, network: true))
        let result = try await client.register(registration)
        XCTAssertEqual(result, credentials)
        XCTAssertEqual(captured?.httpMethod, "POST")
        XCTAssertEqual(captured?.url?.path, "/api/fusion/v1/workers/register")
        XCTAssertNil(captured?.value(forHTTPHeaderField: "Authorization"))
        let body = try XCTUnwrap(capturedBody)
        let object = try XCTUnwrap(try JSONSerialization.jsonObject(with: body) as? [String: Any])
        XCTAssertEqual(object["schema"] as? String, "fusion.mobile.worker.v1")
        XCTAssertEqual(object["platform"] as? String, "ios")
        XCTAssertEqual(object["capabilities"] as? [String], ["position-eval"])
        let consent = try XCTUnwrap(object["consent"] as? [String: Any])
        XCTAssertEqual(consent["compute"] as? Bool, true)
        XCTAssertEqual(consent["network"] as? Bool, true)
    }

    func testLeaseNextEmptyIs204AndUsesBearer() async throws {
        var captured: URLRequest?
        MockCoordinatorURLProtocol.handler = { request, _ in
            captured = request
            return (204, Data())
        }
        let client = try makeClient()
        let task = try await client.leaseNext(credentials: credentials)
        XCTAssertNil(task)
        XCTAssertEqual(captured?.httpMethod, "GET")
        XCTAssertEqual(captured?.url?.path, "/api/fusion/v1/tasks/next")
        XCTAssertEqual(captured?.value(forHTTPHeaderField: "Authorization"), "Bearer bearer-test")
    }

    func testLeaseDecodesTaskAndRejectsUnknownKind() async throws {
        MockCoordinatorURLProtocol.handler = { _, _ in (200, try self.taskData()) }
        let client = try makeClient()
        let maybeTask = try await client.leaseNext(credentials: credentials)
        let task = try XCTUnwrap(maybeTask)
        XCTAssertEqual(task.taskId, "task-1")
        XCTAssertEqual(task.leaseId, "lease-1")
        XCTAssertEqual(task.nonce, "nonce-1")
        XCTAssertEqual(task.kind, "position-eval")
        XCTAssertEqual(task.limits.maxPositions, 200)

        MockCoordinatorURLProtocol.handler = { _, _ in
            (200, try self.taskData(kind: "search-test"))
        }
        do {
            _ = try await client.leaseNext(credentials: credentials)
            XCTFail("unknown task kind must be rejected")
        } catch let error as MobileAPIClientError {
            XCTAssertEqual(error, .unsupportedTask("search-test"))
        }
    }

    func testSubmitResultSendsEnvelopeAndReturnsReceipt() async throws {
        MockCoordinatorURLProtocol.handler = { _, _ in (200, try self.taskData()) }
        let client = try makeClient()
        let maybeTask = try await client.leaseNext(credentials: credentials)
        let task = try XCTUnwrap(maybeTask)
        let start = Date(timeIntervalSince1970: 1_767_000_000)
        let result = MobileResult.ok(task: task, workerId: credentials.workerId,
            resultSha256: String(repeating: "c", count: 64), resultBytes: 3,
            positions: 1, startedAt: start, finishedAt: start.addingTimeInterval(1))

        var captured: URLRequest?
        var capturedBody: Data?
        MockCoordinatorURLProtocol.handler = { request, body in
            captured = request
            capturedBody = body
            return (200, try JSONSerialization.data(withJSONObject:
                ["duplicate": false, "acceptedForValidation": true]))
        }
        let receipt = try await client.submitResult(credentials: credentials,
            taskId: "task-1", result: result, resultBytes: Data([1, 2, 3]))
        XCTAssertEqual(receipt, MobileSubmissionReceipt(duplicate: false,
            acceptedForValidation: true, reason: nil))
        XCTAssertEqual(captured?.httpMethod, "POST")
        XCTAssertEqual(captured?.url?.path, "/api/fusion/v1/tasks/task-1/result")
        XCTAssertEqual(captured?.value(forHTTPHeaderField: "Authorization"), "Bearer bearer-test")
        let body = try XCTUnwrap(capturedBody)
        let object = try XCTUnwrap(try JSONSerialization.jsonObject(with: body) as? [String: Any])
        XCTAssertEqual(object["resultBytesBase64"] as? String, "AQID")
        let encoded = try XCTUnwrap(object["result"] as? [String: Any])
        XCTAssertEqual(encoded["schema"] as? String, "fusion.mobile.result.v1")
        XCTAssertEqual(encoded["status"] as? String, "ok")
        XCTAssertEqual(encoded["taskId"] as? String, "task-1")
        XCTAssertEqual(encoded["workerId"] as? String, "w-test")
        XCTAssertEqual(encoded["leaseId"] as? String, "lease-1")
        XCTAssertEqual(encoded["nonce"] as? String, "nonce-1")
    }

    func testHTTPErrorIsSurfaced() async throws {
        MockCoordinatorURLProtocol.handler = { _, _ in
            (401, try JSONSerialization.data(withJSONObject: ["error": "missing bearer token"]))
        }
        let client = try makeClient()
        do {
            _ = try await client.leaseNext(credentials: credentials)
            XCTFail("401 must throw")
        } catch let error as MobileAPIClientError {
            guard case .httpStatus(let code, _) = error else {
                return XCTFail("unexpected error \(error)")
            }
            XCTAssertEqual(code, 401)
        }
    }

    func testInsecureRemoteBaseURLIsRejectedButLoopbackMayBeAllowed() throws {
        XCTAssertThrowsError(try MobileAPIClient(baseURL: URL(string: "http://coordinator.example")!))
        XCTAssertNoThrow(try MobileAPIClient(baseURL: URL(string: "http://127.0.0.1:8787")!,
                                             allowInsecureLoopback: true))
    }

    func testPinnedTaskSigningKeyAcceptsSignedLeaseAndRejectsTamperedLease() async throws {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [MockCoordinatorURLProtocol.self]
        let session = URLSession(configuration: configuration)
        let client = try MobileAPIClient(baseURL: URL(string: "https://coordinator.example")!,
            session: session, taskSigningPublicKeyBase64: MobileSignatureFixture.publicKey)
        MockCoordinatorURLProtocol.handler = { _, _ in
            (200, Data(MobileSignatureFixture.taskJSON.utf8))
        }
        let lease = try await client.leaseNext(credentials: credentials)
        XCTAssertEqual(lease?.taskId, "task-sign-1")
        let tampered = MobileSignatureFixture.taskJSON
            .replacingOccurrences(of: "task-sign-1", with: "task-sign-2")
        MockCoordinatorURLProtocol.handler = { _, _ in (200, Data(tampered.utf8)) }
        do {
            _ = try await client.leaseNext(credentials: credentials)
            XCTFail("tampered signed lease must be rejected")
        } catch let error as MobileAPIClientError {
            XCTAssertEqual(error, .invalidTaskSignature)
        }
    }
}
