import Foundation
import Security

/// The dashboard's password, for the server it was given to: kept in the
/// keychain so that a session the server no longer knows — its cookie lasts
/// thirty days — is opened again quietly instead of asking.
enum Keychain {
    private static let service = "com.gcc3.gift.password"

    private static func query(_ server: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: server,
        ]
    }

    static func password(for server: String) -> String? {
        var query = query(server)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func save(_ password: String, for server: String) {
        clear(server)
        var query = query(server)
        query[kSecValueData as String] = Data(password.utf8)
        query[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        SecItemAdd(query as CFDictionary, nil)
    }

    static func clear(_ server: String) {
        SecItemDelete(query(server) as CFDictionary)
    }
}
