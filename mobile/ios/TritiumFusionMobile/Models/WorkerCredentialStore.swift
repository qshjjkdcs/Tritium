import Foundation
import Security

protocol WorkerCredentialStore {
    func load(for coordinator: URL) -> MobileWorkerCredentials?
    func save(_ credentials: MobileWorkerCredentials, for coordinator: URL) throws
    func delete(for coordinator: URL)
}

enum WorkerCredentialStoreError: Error, LocalizedError {
    case keychain(OSStatus)

    var errorDescription: String? {
        switch self {
        case .keychain(let status): return "Keychain error \(status)"
        }
    }
}

struct KeychainWorkerCredentialStore: WorkerCredentialStore {
    let service: String

    init(service: String = "org.tritium.fusionmobile.worker-credentials") {
        self.service = service
    }

    private func account(for coordinator: URL) -> String {
        coordinator.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
    }

    func load(for coordinator: URL) -> MobileWorkerCredentials? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account(for: coordinator),
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess, let data = result as? Data else { return nil }
        return try? JSONDecoder().decode(MobileWorkerCredentials.self, from: data)
    }

    func save(_ credentials: MobileWorkerCredentials, for coordinator: URL) throws {
        let data = try JSONEncoder().encode(credentials)
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account(for: coordinator)
        ]
        let values: [String: Any] = [
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ]
        let addStatus = SecItemAdd(query.merging(values) { _, new in new } as CFDictionary, nil)
        if addStatus == errSecDuplicateItem {
            let updateStatus = SecItemUpdate(query as CFDictionary,
                                             [kSecValueData as String: data] as CFDictionary)
            guard updateStatus == errSecSuccess else {
                throw WorkerCredentialStoreError.keychain(updateStatus)
            }
        } else if addStatus != errSecSuccess {
            throw WorkerCredentialStoreError.keychain(addStatus)
        }
    }

    func delete(for coordinator: URL) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account(for: coordinator)
        ]
        SecItemDelete(query as CFDictionary)
    }
}
