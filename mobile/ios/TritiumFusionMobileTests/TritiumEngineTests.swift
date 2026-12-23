import XCTest

final class TritiumEngineTests: XCTestCase {
    let startFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"

    func testStartPositionEvalAndDepth4() {
        XCTAssertTrue(TritiumEngine.initialize())
        XCTAssertEqual(TritiumEngine.evaluate(fen: startFen), 55)
        TritiumEngine.resetSearchState()
        guard let result = TritiumEngine.search(fen: startFen, depth: 4) else {
            XCTFail("depth-4 search failed")
            return
        }
        XCTAssertEqual(result.bestMove, 1804)
        XCTAssertGreaterThan(result.nodes, 0)
    }
}
