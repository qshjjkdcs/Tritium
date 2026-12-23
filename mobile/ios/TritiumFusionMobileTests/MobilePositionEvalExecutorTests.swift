import XCTest

final class MobilePositionEvalExecutorTests: XCTestCase {
    private let startFEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"

    func testExecutesStartPositionAtDepth4() throws {
        let work = MobilePositionEvalWork(schema: MobilePositionEvalWork.expectedSchema,
                                          positions: [startFEN], depth: 4)
        XCTAssertTrue(TritiumEngine.initialize())
        TritiumEngine.resetSearchState()
        let execution = try MobilePositionEvalExecutor().run(taskId: "task-exec-1", work: work)
        XCTAssertEqual(execution.document.schema, "fusion.mobile.position-eval.result.v1")
        XCTAssertEqual(execution.document.taskId, "task-exec-1")
        XCTAssertEqual(execution.document.depth, 4)
        XCTAssertEqual(execution.document.results.count, 1)
        XCTAssertEqual(execution.document.results[0].staticScore, 55)
        XCTAssertEqual(execution.document.results[0].bestMove, 1804)
        XCTAssertGreaterThan(execution.document.results[0].nodes, 0)
        XCTAssertGreaterThanOrEqual(execution.document.elapsedMilliseconds, 0)
        let decoded = try JSONDecoder().decode(MobilePositionEvalResultDocument.self,
                                               from: execution.bytes)
        XCTAssertEqual(decoded, execution.document)
        XCTAssertFalse(execution.bytes.isEmpty)
    }

    func testRejectsInvalidTask() {
        let work = MobilePositionEvalWork(schema: MobilePositionEvalWork.expectedSchema,
                                          positions: [startFEN], depth: 4)
        XCTAssertThrowsError(try MobilePositionEvalExecutor().run(taskId: "", work: work)) {
            XCTAssertEqual($0 as? MobilePositionEvalExecutionError, .invalidTask)
        }
        let badDepth = MobilePositionEvalWork(schema: MobilePositionEvalWork.expectedSchema,
                                              positions: [startFEN], depth: 0)
        XCTAssertThrowsError(try MobilePositionEvalExecutor().run(taskId: "task-exec-1",
                                                                   work: badDepth)) {
            XCTAssertEqual($0 as? MobilePositionEvalExecutionError, .invalidTask)
        }
    }

    func testCancellationIsCooperative() {
        let work = MobilePositionEvalWork(schema: MobilePositionEvalWork.expectedSchema,
                                          positions: [startFEN], depth: 1)
        XCTAssertThrowsError(try MobilePositionEvalExecutor().run(taskId: "task-exec-1",
                                                                   work: work,
                                                                   shouldCancel: { true })) {
            XCTAssertEqual($0 as? MobilePositionEvalExecutionError, .cancelled)
        }
    }
}
