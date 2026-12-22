import XCTest

final class PositionEvalRunnerTests: XCTestCase {
    let startFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"

    func testBoundedBatchAndStartScore() throws {
        let summary = try StaticPositionEvalRunner().run(
            StaticPositionEvalTask(taskId: "test-batch", positions: [startFen]))
        XCTAssertEqual(summary.schema, StaticPositionEvalSummary.resultSchema)
        XCTAssertEqual(summary.taskId, "test-batch")
        XCTAssertEqual(summary.evaluated, 1)
        XCTAssertEqual(summary.scores, [55])
    }

    func testRejectsEmptyOversizedAndInvalidPosition() {
        let runner = StaticPositionEvalRunner()
        XCTAssertThrowsError(try runner.run(StaticPositionEvalTask(taskId: "empty", positions: [])))
        XCTAssertThrowsError(try runner.run(StaticPositionEvalTask(
            taskId: "oversized", positions: Array(repeating: startFen, count: 201))))
        XCTAssertThrowsError(try runner.run(StaticPositionEvalTask(
            taskId: "bad-fen", positions: ["not a fen"])))
    }

    func testCancellationStopsBeforeEvaluation() {
        let runner = StaticPositionEvalRunner()
        XCTAssertThrowsError(try runner.run(
            StaticPositionEvalTask(taskId: "cancel", positions: [startFen]),
            shouldCancel: { true })) { error in
                XCTAssertEqual(error as? PositionEvalError, .cancelled)
            }
    }
}
