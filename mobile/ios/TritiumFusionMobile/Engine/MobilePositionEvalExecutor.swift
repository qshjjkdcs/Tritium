import Foundation

struct MobilePositionEvalResultEntry: Codable, Equatable {
    let staticScore: Int32
    let bestMove: Int32
    let nodes: UInt64
}

struct MobilePositionEvalResultDocument: Codable, Equatable {
    static let resultSchema = "fusion.mobile.position-eval.result.v1"
    let schema: String
    let taskId: String
    let depth: Int
    let results: [MobilePositionEvalResultEntry]
    let elapsedMilliseconds: Int

    init(taskId: String, depth: Int, results: [MobilePositionEvalResultEntry],
         elapsedMilliseconds: Int) {
        self.schema = Self.resultSchema
        self.taskId = taskId
        self.depth = depth
        self.results = results
        self.elapsedMilliseconds = elapsedMilliseconds
    }
}

enum MobilePositionEvalExecutionError: LocalizedError, Equatable {
    case invalidTask
    case engineUnavailable
    case invalidPosition
    case cancelled

    var errorDescription: String? {
        switch self {
        case .invalidTask: return "Invalid position-eval task."
        case .engineUnavailable: return "Embedded engine did not initialize."
        case .invalidPosition: return "Task contained an invalid FEN or engine search failed."
        case .cancelled: return "Task was cancelled."
        }
    }
}

struct MobilePositionEvalExecution {
    let document: MobilePositionEvalResultDocument
    let bytes: Data
}

/// Executes only a previously validated data-only position-eval work definition.
/// No downloaded code or executable path is accepted.
struct MobilePositionEvalExecutor {
    func run(taskId: String, work: MobilePositionEvalWork,
             shouldCancel: () -> Bool = { false }) throws -> MobilePositionEvalExecution {
        guard work.schema == MobilePositionEvalWork.expectedSchema,
              !taskId.isEmpty, taskId.count <= 128,
              !work.positions.isEmpty,
              work.positions.count <= StaticPositionEvalRunner.maxPositions,
              work.depth >= MobilePositionEvalWork.minimumDepth,
              work.depth <= MobilePositionEvalWork.maximumDepth else {
            throw MobilePositionEvalExecutionError.invalidTask
        }
        guard TritiumEngine.initialize() else {
            throw MobilePositionEvalExecutionError.engineUnavailable
        }
        let started = Date()
        var entries: [MobilePositionEvalResultEntry] = []
        entries.reserveCapacity(work.positions.count)
        for fen in work.positions {
            if shouldCancel() { throw MobilePositionEvalExecutionError.cancelled }
            let staticScore = TritiumEngine.evaluate(fen: fen)
            if staticScore == 32002 { throw MobilePositionEvalExecutionError.invalidPosition }
            guard let search = TritiumEngine.search(fen: fen, depth: Int32(work.depth)) else {
                throw MobilePositionEvalExecutionError.invalidPosition
            }
            entries.append(MobilePositionEvalResultEntry(staticScore: staticScore,
                bestMove: search.bestMove, nodes: search.nodes))
        }
        let elapsed = Int(Date().timeIntervalSince(started) * 1000.0)
        let document = MobilePositionEvalResultDocument(taskId: taskId, depth: work.depth,
            results: entries, elapsedMilliseconds: elapsed)
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        do {
            return MobilePositionEvalExecution(document: document,
                                               bytes: try encoder.encode(document))
        } catch {
            throw MobilePositionEvalExecutionError.invalidTask
        }
    }
}
