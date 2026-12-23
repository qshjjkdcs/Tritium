import XCTest

final class AppModelTests: XCTestCase {
    @MainActor
    private func makeModel() -> AppModel {
        let suite = "fusion.mobile.tests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defaults.removePersistentDomain(forName: suite)
        return AppModel(settingsStore: VolunteerSettingsStore(defaults: defaults))
    }

    @MainActor
    func testStartRunsStandaloneDemoEvaluation() {
        let model = makeModel()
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
        let model = makeModel()
        model.start()
        XCTAssertNil(model.lastEvaluation)
        XCTAssertFalse(model.isRunning)
        XCTAssertEqual(model.statusText, "Not contributing")
    }

    @MainActor
    func testVolunteerSettingsPersistAcrossAppModelRecreation() {
        let suite = "fusion.mobile.tests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defaults.removePersistentDomain(forName: suite)
        defer { defaults.removePersistentDomain(forName: suite) }
        let store = VolunteerSettingsStore(defaults: defaults)
        let first = AppModel(settingsStore: store)
        first.consentGranted = true
        first.profile = .balanced
        first.wifiOnly = false
        first.cellularAllowed = true
        first.chargeOnly = true
        first.networkConsentGranted = true
        first.coordinatorURLString = "https://coordinator.example"
        let restored = AppModel(settingsStore: store)
        XCTAssertTrue(restored.consentGranted)
        XCTAssertEqual(restored.profile, .balanced)
        XCTAssertFalse(restored.wifiOnly)
        XCTAssertTrue(restored.cellularAllowed)
        XCTAssertTrue(restored.chargeOnly)
        XCTAssertTrue(restored.networkConsentGranted)
        XCTAssertEqual(restored.coordinatorURLString, "https://coordinator.example")
    }

    @MainActor
    func testNetworkTaskIsGatedByNetworkConsent() async {
        let model = makeModel()
        model.consentGranted = true
        model.coordinatorURLString = "https://coordinator.example"
        await model.runOneCoordinatorTask()
        XCTAssertEqual(model.networkStatusText, "Compute and network consent are required.")
        XCTAssertFalse(model.isNetworkRunning)
        XCTAssertNil(model.lastNetworkTaskId)
    }

    func testLegacySettingsWithoutCoordinatorFieldsStillDecode() throws {
        let legacy = Data(#"{"consentGranted":true,"profile":"balanced","wifiOnly":false,"cellularAllowed":true,"chargeOnly":true}"#.utf8)
        let decoded = try JSONDecoder().decode(VolunteerSettings.self, from: legacy)
        XCTAssertTrue(decoded.consentGranted)
        XCTAssertEqual(decoded.profile, .balanced)
        XCTAssertFalse(decoded.networkConsentGranted)
        XCTAssertEqual(decoded.coordinatorURLString, "")
    }
}
