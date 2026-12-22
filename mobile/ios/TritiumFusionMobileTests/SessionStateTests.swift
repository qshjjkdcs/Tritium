import XCTest

final class SessionStateTests: XCTestCase {
    func testLifecycleAndReset() throws {
        var t = try reduceMobileSession(MobileSessionState(), .arm)
        XCTAssertEqual(t.state.phase, .scheduled)
        XCTAssertEqual(t.effects, [.scheduleBackgroundTask])
        t = try reduceMobileSession(t.state, .begin)
        XCTAssertEqual(t.state.phase, .running)
        t = try reduceMobileSession(t.state, .finish)
        XCTAssertEqual(t.state.phase, .completed)
        XCTAssertEqual(t.effects, [.saveResult, .recordVerifiedStats])
        t = try reduceMobileSession(t.state, .reset)
        XCTAssertEqual(t.state.phase, .idle)
        XCTAssertTrue(t.effects.isEmpty)
    }

    func testExpirationCheckpointsAndResumes() throws {
        var t = try reduceMobileSession(MobileSessionState(), .arm)
        t = try reduceMobileSession(t.state, .begin)
        t = try reduceMobileSession(t.state, .expire)
        XCTAssertEqual(t.state.phase, .paused)
        XCTAssertEqual(t.state.pausedReason, "os-expired")
        XCTAssertEqual(t.effects, [.stopWork, .saveCheckpoint])
        t = try reduceMobileSession(t.state, .arm)
        XCTAssertEqual(t.state.phase, .scheduled)
        XCTAssertNil(t.state.pausedReason)
        t = try reduceMobileSession(t.state, .begin)
        XCTAssertEqual(t.state.phase, .running)
    }

    func testInvalidTransitionsThrow() throws {
        XCTAssertThrowsError(try reduceMobileSession(MobileSessionState(), .begin))
        var t = try reduceMobileSession(MobileSessionState(), .arm)
        t = try reduceMobileSession(t.state, .begin)
        t = try reduceMobileSession(t.state, .cancel)
        XCTAssertEqual(t.state.phase, .cancelled)
        XCTAssertThrowsError(try reduceMobileSession(t.state, .begin))
        t = try reduceMobileSession(t.state, .reset)
        XCTAssertEqual(t.state.phase, .idle)
    }
}
