import Foundation
import CryptoKit

/// Data-only work definition fetched from a task payload URL.
struct MobilePositionEvalWork: Decodable, Equatable {
    static let expectedSchema = "fusion.mobile.positions.v1"
    static let minimumDepth = 1
    static let maximumDepth = 20

    let schema: String
    let positions: [String]
    let depth: Int

    func validationError(limits: MobileTaskLimits) -> String? {
        guard schema == Self.expectedSchema else { return "unexpected work schema" }
        guard !positions.isEmpty, positions.count <= StaticPositionEvalRunner.maxPositions else {
            return "positions out of range"
        }
        guard Double(positions.count) <= limits.maxPositions else { return "positions exceed task limit" }
        guard depth >= Self.minimumDepth, depth <= Self.maximumDepth else { return "depth out of range" }
        for fen in positions {
            let fields = fen.split(whereSeparator: { $0.isWhitespace })
            guard fen.utf8.count <= 120, fields.count >= 4, fen.contains("/") else {
                return "invalid FEN"
            }
        }
        return nil
    }
}

enum MobilePayloadError: LocalizedError, Equatable {
    case insecureURL
    case tooLarge
    case invalidResponse
    case httpStatus(Int)
    case sizeMismatch(expected: Int, actual: Int)
    case hashMismatch
    case invalidWork(String)

    var errorDescription: String? {
        switch self {
        case .insecureURL: return "Task payload URL must use HTTPS."
        case .tooLarge: return "Task payload exceeds the task memory limit."
        case .invalidResponse: return "Task payload server returned an invalid response."
        case .httpStatus(let code): return "Task payload server returned HTTP \(code)."
        case .sizeMismatch(let expected, let actual):
            return "Task payload size mismatch: expected \(expected), got \(actual)."
        case .hashMismatch: return "Task payload SHA-256 mismatch."
        case .invalidWork(let detail): return "Invalid position-eval task: \(detail)."
        }
    }
}

struct MobilePositionEvalPayloadLoader {
    static let maximumPayloadBytes = 16 * 1024 * 1024

    let session: URLSession

    init(session: URLSession = .shared) {
        self.session = session
    }

    func load(lease: MobileTaskLease) async throws -> MobilePositionEvalWork {
        guard lease.kind == "position-eval" else {
            throw MobilePayloadError.invalidWork("task kind is not position-eval")
        }
        guard let url = URL(string: lease.payload.url),
              let scheme = url.scheme?.lowercased(), scheme == "https" else {
            throw MobilePayloadError.insecureURL
        }
        guard let expectedBytes = lease.payload.bytes else {
            throw MobilePayloadError.invalidWork("payload byte count is missing")
        }
        guard expectedBytes >= 0,
              Double(expectedBytes) <= lease.limits.maxMemoryBytes,
              expectedBytes <= Self.maximumPayloadBytes else {
            throw MobilePayloadError.tooLarge
        }
        let (data, response) = try await session.data(from: url)
        guard let http = response as? HTTPURLResponse else {
            throw MobilePayloadError.invalidResponse
        }
        guard http.statusCode == 200 else {
            throw MobilePayloadError.httpStatus(http.statusCode)
        }
        guard data.count == expectedBytes else {
            throw MobilePayloadError.sizeMismatch(expected: expectedBytes, actual: data.count)
        }
        guard lease.payload.sha256.lowercased() == Self.sha256Hex(data) else {
            throw MobilePayloadError.hashMismatch
        }
        let work: MobilePositionEvalWork
        do {
            work = try JSONDecoder().decode(MobilePositionEvalWork.self, from: data)
        } catch {
            throw MobilePayloadError.invalidWork("could not decode JSON")
        }
        if let detail = work.validationError(limits: lease.limits) {
            throw MobilePayloadError.invalidWork(detail)
        }
        return work
    }

    static func sha256Hex(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }
}
