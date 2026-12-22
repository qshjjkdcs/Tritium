import XCTest

final class AppModelTests: XCTestCase {
    @MainActor
    func testStartRunsStandaloneDemoEvaluation() {
        let model = AppModel()
        model.consentGranted = true
        model.start()
        XCTAssertEqual(model.lastEvaluation, 55)
        XCTAssertEqual(model.lastEvaluatedCount, 1)
        XCTAssertFalse(model.isRunning)
        XCTAssertNil(model.lastTaskError)
        XCTAssertEqual(model.statusText, "Demo complete: evaluated 1 position")
    }

    @MainActor
    func testStartWithoutConsentDoesNothing() {
        let model = AppModel()
        model.start()
        XCTAssertNil(model.lastEvaluation)
        XCTAssertFalse(model.isRunning)
        XCTAssertEqual(model.statusText, "Not contributing")
    }
}
