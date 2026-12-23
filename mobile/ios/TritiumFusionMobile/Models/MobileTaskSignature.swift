import Foundation
import CryptoKit

enum MobileTaskSignatureError: LocalizedError, Equatable {
    case invalidTaskJSON
    case invalidPublicKey
    case invalidSignature
    case canonicalEncodingFailed

    var errorDescription: String? {
        switch self {
        case .invalidTaskJSON: return "Task lease is not a JSON object."
        case .invalidPublicKey: return "Pinned task-signing public key is invalid."
        case .invalidSignature: return "Task lease signature is invalid."
        case .canonicalEncodingFailed: return "Could not canonicalize the task lease."
        }
    }
}

/// Verification profile for signed Fusion Mobile task manifests.
///
/// The reference coordinator signs UTF-8 canonical JSON: sorted object keys,
/// compact separators, JSON string escaping, no trailing signature field, and
/// unescaped slashes. Public keys and signatures use base64url.
enum MobileTaskSignature {
    static func canonicalData(leaseData: Data) throws -> Data {
        guard var object = try JSONSerialization.jsonObject(with: leaseData) as? [String: Any] else {
            throw MobileTaskSignatureError.invalidTaskJSON
        }
        guard object.removeValue(forKey: "signature") != nil else {
            throw MobileTaskSignatureError.invalidSignature
        }
        guard JSONSerialization.isValidJSONObject(object) else {
            throw MobileTaskSignatureError.invalidTaskJSON
        }
        do {
            return try JSONSerialization.data(withJSONObject: object,
                options: [.sortedKeys, .withoutEscapingSlashes])
        } catch {
            throw MobileTaskSignatureError.canonicalEncodingFailed
        }
    }

    static func verify(leaseData: Data, publicKeyBase64: String) -> Bool {
        guard let publicKeyData = decodeBase64URL(publicKeyBase64),
              let publicKey = try? Curve25519.Signing.PublicKey(rawRepresentation: publicKeyData) else {
            return false
        }
        guard let object = try? JSONSerialization.jsonObject(with: leaseData) as? [String: Any],
              let signature = object["signature"] as? String,
              let signatureData = decodeBase64URL(signature) else { return false }
        guard let canonical = try? canonicalData(leaseData: leaseData) else { return false }
        return publicKey.isValidSignature(signatureData, for: canonical)
    }

    static func decodeBase64URL(_ value: String) -> Data? {
        var base64 = value.replacingOccurrences(of: "-", with: "+")
                            .replacingOccurrences(of: "_", with: "/")
        let remainder = base64.count % 4
        if remainder > 0 { base64 += String(repeating: "=", count: 4 - remainder) }
        return Data(base64Encoded: base64)
    }
}
