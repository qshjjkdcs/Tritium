import Foundation

struct MobileWorkerCredentials: Codable, Equatable {
    let workerId: String
    let workerToken: String
}

struct MobileRegistration: Encodable {
    struct Consent: Encodable {
        let compute: Bool
        let network: Bool
    }

    let schema = "fusion.mobile.worker.v1"
    let deviceKey: String
    let appVersion: String
    let platform = "ios"
    let capabilities: [String]
    let profiles: [String]
    let consent: Consent

    init(deviceKey: String, appVersion: String, capabilities: [String],
         profiles: [String], consent: Consent) {
        self.deviceKey = deviceKey
        self.appVersion = appVersion
        self.capabilities = capabilities
        self.profiles = profiles
        self.consent = consent
    }
}

struct MobileArtifact: Decodable, Equatable {
    let sha256: String
    let url: String
    let bytes: Int?
}

struct MobileTaskLimits: Decodable, Equatable {
    let maxPositions: Double
    let maxSeconds: Double
    let maxMemoryBytes: Double
}

/// Lease envelope returned by `GET /api/fusion/v1/tasks/next`.
/// Extra task-specific fields are intentionally ignored by Codable.
struct MobileTaskLease: Decodable, Equatable {
    static let supportedKinds: Set<String> = ["position-eval", "selfplay", "engine-match"]

    let schema: String
    let protocolVersion: String
    let taskId: String
    let kind: String
    let leaseId: String
    let nonce: String
    let signature: String
    let model: MobileArtifact
    let payload: MobileArtifact
    let limits: MobileTaskLimits
    let issuedAt: String
    let expiresAt: String
}

struct MobileResult: Encodable {
    struct Metrics: Encodable {
        let positions: Int
    }

    let schema = "fusion.mobile.result.v1"
    let taskId: String
    let leaseId: String
    let workerId: String
    let nonce: String
    let status: String
    let resultSha256: String?
    let resultBytes: Int?
    let metrics: Metrics?
    let error: String?
    let startedAt: String
    let finishedAt: String

    static func ok(task: MobileTaskLease, workerId: String, resultSha256: String,
                   resultBytes: Int, positions: Int, startedAt: Date,
                   finishedAt: Date) -> MobileResult {
        MobileResult(taskId: task.taskId, leaseId: task.leaseId, workerId: workerId,
                     nonce: task.nonce, status: "ok", resultSha256: resultSha256,
                     resultBytes: resultBytes, metrics: Metrics(positions: positions),
                     error: nil, startedAt: timestamp(startedAt),
                     finishedAt: timestamp(finishedAt))
    }

    static func failure(task: MobileTaskLease, workerId: String, error: String,
                        status: String = "failed", startedAt: Date,
                        finishedAt: Date) -> MobileResult {
        MobileResult(taskId: task.taskId, leaseId: task.leaseId, workerId: workerId,
                     nonce: task.nonce, status: status, resultSha256: nil,
                     resultBytes: nil, metrics: nil, error: error,
                     startedAt: timestamp(startedAt), finishedAt: timestamp(finishedAt))
    }

    private static func timestamp(_ date: Date) -> String {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.string(from: date)
    }
}

struct MobileResultEnvelope: Encodable {
    let result: MobileResult
    let resultBytesBase64: String?
}

struct MobileSubmissionReceipt: Decodable, Equatable {
    let duplicate: Bool?
    let acceptedForValidation: Bool?
    let reason: String?
}

enum MobileAPIClientError: LocalizedError, Equatable {
    case invalidBaseURL
    case insecureBaseURL
    case invalidResponse
    case httpStatus(Int, String)
    case decoding(String)
    case invalidRegistrationResponse
    case invalidTaskSignature
    case protocolMismatch(String)
    case unsupportedTask(String)

    var errorDescription: String? {
        switch self {
        case .invalidBaseURL: return "Invalid coordinator URL."
        case .insecureBaseURL: return "The coordinator URL must use HTTPS."
        case .invalidResponse: return "The coordinator returned an invalid response."
        case .httpStatus(let code, let body): return "Coordinator HTTP \(code): \(body)"
        case .decoding(let detail): return "Invalid coordinator response: \(detail)"
        case .invalidRegistrationResponse: return "Coordinator returned empty worker credentials."
        case .invalidTaskSignature: return "Task lease signature verification failed."
        case .protocolMismatch(let detail): return "Unsupported coordinator protocol: \(detail)"
        case .unsupportedTask(let kind): return "Unsupported mobile task kind: \(kind)"
        }
    }
}

struct MobileAPIClient {
    let baseURL: URL
    let session: URLSession
    let taskSigningPublicKeyBase64: String?

    /// Production requires HTTPS. Plain HTTP is allowed only for an explicitly
    /// requested loopback URL, which is useful for local reference testing.
    init(baseURL: URL, session: URLSession = .shared,
         allowInsecureLoopback: Bool = false,
         taskSigningPublicKeyBase64: String? = nil) throws {
        guard let scheme = baseURL.scheme?.lowercased(),
              let host = baseURL.host?.lowercased(), !host.isEmpty else {
            throw MobileAPIClientError.invalidBaseURL
        }
        let loopback = host == "localhost" || host == "127.0.0.1" || host == "::1"
        if scheme != "https" && !(allowInsecureLoopback && loopback && scheme == "http") {
            throw MobileAPIClientError.insecureBaseURL
        }
        self.baseURL = baseURL
        self.session = session
        self.taskSigningPublicKeyBase64 = taskSigningPublicKeyBase64
    }

    func register(_ registration: MobileRegistration) async throws -> MobileWorkerCredentials {
        var request = makeRequest(path: "api/fusion/v1/workers/register", method: "POST")
        request.httpBody = try JSONEncoder().encode(registration)
        let (data, _) = try await send(request)
        do {
            let credentials = try JSONDecoder().decode(MobileWorkerCredentials.self, from: data)
            guard !credentials.workerId.isEmpty, !credentials.workerToken.isEmpty else {
                throw MobileAPIClientError.invalidRegistrationResponse
            }
            return credentials
        } catch let error as MobileAPIClientError {
            throw error
        } catch {
            throw MobileAPIClientError.decoding(error.localizedDescription)
        }
    }

    func leaseNext(credentials: MobileWorkerCredentials) async throws -> MobileTaskLease? {
        let request = makeRequest(path: "api/fusion/v1/tasks/next", method: "GET",
                                  token: credentials.workerToken)
        let (data, response) = try await send(request)
        if response.statusCode == 204 { return nil }
        do {
            let task = try JSONDecoder().decode(MobileTaskLease.self, from: data)
            if let key = taskSigningPublicKeyBase64, !key.isEmpty {
                guard MobileTaskSignature.verify(leaseData: data, publicKeyBase64: key) else {
                    throw MobileAPIClientError.invalidTaskSignature
                }
            }
            guard task.schema == "fusion.mobile.task.v1" else {
                throw MobileAPIClientError.protocolMismatch("unexpected task schema")
            }
            guard task.protocolVersion == "fusion-mobile-v1" else {
                throw MobileAPIClientError.protocolMismatch(task.protocolVersion)
            }
            guard MobileTaskLease.supportedKinds.contains(task.kind) else {
                throw MobileAPIClientError.unsupportedTask(task.kind)
            }
            guard task.model.url.lowercased().hasPrefix("https://"),
                  task.payload.url.lowercased().hasPrefix("https://") else {
                throw MobileAPIClientError.protocolMismatch("artifacts must use HTTPS")
            }
            return task
        } catch let error as MobileAPIClientError {
            throw error
        } catch {
            throw MobileAPIClientError.decoding(error.localizedDescription)
        }
    }

    func submitResult(credentials: MobileWorkerCredentials, taskId: String,
                      result: MobileResult, resultBytes: Data?) async throws
        -> MobileSubmissionReceipt {
        let escaped = taskId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? taskId
        let body = MobileResultEnvelope(result: result,
                                        resultBytesBase64: resultBytes?.base64EncodedString())
        var request = makeRequest(path: "api/fusion/v1/tasks/\(escaped)/result",
                                  method: "POST", token: credentials.workerToken)
        request.httpBody = try JSONEncoder().encode(body)
        let (data, _) = try await send(request)
        do {
            return try JSONDecoder().decode(MobileSubmissionReceipt.self, from: data)
        } catch {
            throw MobileAPIClientError.decoding(error.localizedDescription)
        }
    }

    private func makeRequest(path: String, method: String,
                             token: String? = nil) -> URLRequest {
        var request = URLRequest(url: baseURL.appendingPathComponent(path))
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        return request
    }

    private func send(_ request: URLRequest) async throws
        -> (Data, HTTPURLResponse) {
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw MobileAPIClientError.invalidResponse
        }
        guard (200..<300).contains(http.statusCode) else {
            let body = String(data: data, encoding: .utf8) ?? ""
            throw MobileAPIClientError.httpStatus(http.statusCode, body)
        }
        return (data, http)
    }
}
