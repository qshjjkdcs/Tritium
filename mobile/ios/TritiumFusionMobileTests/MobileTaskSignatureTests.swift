import XCTest

enum MobileSignatureFixture {
    static let publicKey = "lkpUh87DbRs2hAAv827fBCs9cCFkqeTe4rMniuly6u0"
    static let taskJSON = #"{"schema":"fusion.mobile.task.v1","protocolVersion":"fusion-mobile-v1","taskId":"task-sign-1","kind":"position-eval","leaseId":"lease-sign-1","nonce":"nonce-sign-1","model":{"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","url":"https://models.example/base.bin"},"payload":{"sha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","url":"https://data.example/task.json","bytes":100},"limits":{"maxPositions":10,"maxSeconds":30,"maxMemoryBytes":1000},"issuedAt":"2026-12-23T00:00:00.000Z","expiresAt":"2026-12-23T01:00:00.000Z","signature":"xyjhKHHh8UK9NQrc_hLgrz0d1cPYVOMaezh5yysT6_AmYh5xiWiMFQ1KXkcO4Zlr1Tnf2rQmIseQu0wqAcrXBg"}"#
}

final class MobileTaskSignatureTests: XCTestCase {
    func testNodeGeneratedEd25519SignatureVerifies() {
        let data = Data(MobileSignatureFixture.taskJSON.utf8)
        XCTAssertTrue(MobileTaskSignature.verify(leaseData: data,
                                                  publicKeyBase64: MobileSignatureFixture.publicKey))
        let canonical = try! MobileTaskSignature.canonicalData(leaseData: data)
        let text = String(decoding: canonical, as: UTF8.self)
        XCTAssertFalse(text.contains("signature"))
        XCTAssertTrue(text.contains("\"limits\":{\"maxMemoryBytes\":1000,\"maxPositions\":10,\"maxSeconds\":30}"))
        XCTAssertTrue(text.contains("\"url\":\"https://data.example/task.json\""))
    }

    func testTamperedLeaseAndWrongKeyAreRejected() {
        let data = Data(MobileSignatureFixture.taskJSON.utf8)
        let tampered = Data(MobileSignatureFixture.taskJSON
            .replacingOccurrences(of: "task-sign-1", with: "task-sign-2").utf8)
        XCTAssertFalse(MobileTaskSignature.verify(leaseData: tampered,
                                                  publicKeyBase64: MobileSignatureFixture.publicKey))
        XCTAssertFalse(MobileTaskSignature.verify(leaseData: data,
                                                  publicKeyBase64: String(repeating: "A", count: 43)))
        XCTAssertFalse(MobileTaskSignature.verify(leaseData: data, publicKeyBase64: "not-a-key"))
    }
}
