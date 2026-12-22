import Foundation

struct StaticPositionEvalTask: Codable, Equatable {
    let taskId: String
    let positions: [String]
}

struct StaticPositionEvalSummary: Codable, Equatable {
    let schema: String
    let taskId: String
    let evaluated: Int
    let scores: [Int32]
    let elapsedMilliseconds: Int

    static let resultSchema = "fusion.mobile.static-position-eval.result.v1"
}

enum PositionEvalError: LocalizedError, Equatable {
    case engineUnavailable
    case invalidTask
    case cancelled
    case invalidPosition

    var errorDescription: String? {
        switch self {
        case .engineUnavailable: return "Embedded engine did not initialize."
        case .invalidTask: return "Task is not a bounded position-evaluation batch."
        case .cancelled: return "Task was cancelled."
        case .invalidPosition: return "Task contained an invalid FEN."
        }
    }
}

/// Serial, bounded mobile task handler. Compose with ResourcePolicy before starting
/// real sessions; this runner only validates and evaluates the requested batch.
final class StaticPositionEvalRunner {
    static let maxPositions = 200

    func run(_ task: StaticPositionEvalTask,
             shouldCancel: () -> Bool = { false }) throws -> StaticPositionEvalSummary {
        guard !task.positions.isEmpty, task.positions.count <= Self.maxPositions else {
            throw PositionEvalError.invalidTask
        }
        guard !task.taskId.isEmpty, task.taskId.count <= 128 else {
            throw PositionEvalError.invalidTask
        }
        guard TritiumEngine.initialize() else {
            throw PositionEvalError.engineUnavailable
        }
        let start = Date()
        var scores: [Int32] = []
        scores.reserveCapacity(task.positions.count)
        for fen in task.positions {
            if shouldCancel() { throw PositionEvalError.cancelled }
            let score = TritiumEngine.evaluate(fen: fen)
            if score == 32002 { throw PositionEvalError.invalidPosition }
            scores.append(score)
        }
        let elapsed = Int(Date().timeIntervalSince(start) * 1000.0)
        return StaticPositionEvalSummary(schema: StaticPositionEvalSummary.resultSchema,
                                         taskId: task.taskId,
                                         evaluated: scores.count,
                                         scores: scores,
                                         elapsedMilliseconds: elapsed)
    }
}
