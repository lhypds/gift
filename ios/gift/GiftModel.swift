import Foundation
import Observation
import UIKit
import UserNotifications

/// The app's state: which gift server, whether it has let this phone in, what
/// it last said, and whether notifications reach the phone.
@MainActor
@Observable
final class GiftModel {
    static let shared = GiftModel()

    private static let serverKey = "gift:server"

    /// The server's address as it was last typed and found to be gift's; empty
    /// until one has been.
    private(set) var server: String

    /// What the server last said. Nil until it has, and while it is locked.
    private(set) var status: Status?
    /// The server is locked and this phone has not given the password.
    private(set) var shut = false
    private(set) var loading = false
    /// Why the server could not be asked, the last time it was.
    private(set) var loadError: String?

    /// Whether this phone lets gift show notifications.
    private(set) var allowed: Bool?
    /// This phone's token for Apple's push service, once Apple has given it.
    private(set) var deviceToken: String?
    /// The token the server was last handed, and whether it said it pushes.
    private var registered: String?
    private(set) var serverPushes: Bool?

    var isConnected: Bool { !server.isEmpty }
    var api: GiftAPI? { GiftAPI.url(from: server).map(GiftAPI.init(baseURL:)) }
    /// The server's name without its scheme: what the app calls it.
    var host: String {
        guard let url = GiftAPI.url(from: server), let host = url.host else { return server }
        return url.port.map { "\(host):\($0)" } ?? host
    }

    private init() {
        server = UserDefaults.standard.string(forKey: Self.serverKey) ?? ""
    }

    // MARK: Connecting

    /// Whether a server is gift's and whether it is locked, without changing
    /// anything: what the way-in box asks before it asks for a password.
    func probe(_ typed: String) async throws -> Bool {
        guard let url = GiftAPI.url(from: typed) else { throw APIError.badServer }
        do {
            _ = try await GiftAPI(baseURL: url).status()
            return false
        } catch let error as APIError where error.isLocked {
            return true
        }
    }

    /// Opens a server — with its password, where it has one — and makes it
    /// the app's.
    func connect(_ typed: String, password: String?) async throws {
        guard let url = GiftAPI.url(from: typed) else { throw APIError.badServer }
        let api = GiftAPI(baseURL: url)
        if let password, !password.isEmpty { try await api.login(password) }
        let fresh = try await api.status()

        let address = url.absoluteString
        if address != server { await leave() }
        server = address
        UserDefaults.standard.set(address, forKey: Self.serverKey)
        if let password, !password.isEmpty { Keychain.save(password, for: address) }
        status = fresh
        shut = false
        loadError = nil
        await askToNotify()
        await register()
    }

    /// The lock button: this phone's session is forgotten, the password with
    /// it, and nothing more is pushed to it until the password is given again.
    func lock() async {
        guard let api else { return }
        await unregister()
        await api.logout()
        api.forgetSession()
        Keychain.clear(server)
        status = nil
        shut = true
    }

    /// Leaves the server altogether: the way-in box asks for one again.
    func disconnect() async {
        await leave()
        server = ""
        UserDefaults.standard.removeObject(forKey: Self.serverKey)
        status = nil
        shut = false
        loadError = nil
    }

    private func leave() async {
        guard let api else { return }
        await unregister()
        await api.logout()
        api.forgetSession()
        Keychain.clear(server)
    }

    // MARK: The dashboard

    /// Asks the server for everything again; what it says replaces the lists.
    func load() async {
        guard let api, !loading else { return }
        loading = true
        defer { loading = false }
        do {
            status = try await fetch(api)
            shut = false
            loadError = nil
            await register()
        } catch let error as APIError where error.isLocked {
            status = nil
            shut = true
            loadError = nil
        } catch {
            loadError = error.localizedDescription
        }
    }

    /// The status; where the session has run out and the password is known,
    /// it is given again first, quietly.
    private func fetch(_ api: GiftAPI) async throws -> Status {
        do {
            return try await api.status()
        } catch let error as APIError where error.isLocked {
            guard let password = Keychain.password(for: server) else { throw error }
            do {
                try await api.login(password)
            } catch let refused as APIError where refused.status == 401 {
                // It is not the password any more.
                Keychain.clear(server)
                throw error
            }
            return try await api.status()
        }
    }

    /// The × on a notification: off the list at once, off the phone's own
    /// list of what arrived, and then off the server's. The reload shows what
    /// the server ended up with, so one that could not be removed comes back.
    func dismiss(_ notification: GiftNotification) async {
        guard let api else { return }
        status?.notifications.removeAll { $0.id == notification.id }
        UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [notification.id])
        try? await api.dismiss(notification.id)
        await load()
    }

    /// Sends this server a notification, to see one arrive.
    func sendTest() async throws {
        guard let api else { return }
        try await api.notify(
            title: String(localized: "Hello"),
            message: String(localized: "A test notification from \(UIDevice.current.name)."),
            app: "gift"
        )
        await load()
    }

    // MARK: Notifications

    /// Asks, the first time, whether gift may show notifications; allowed,
    /// asks Apple for the token they are sent to.
    func askToNotify() async {
        let center = UNUserNotificationCenter.current()
        var settings = await center.notificationSettings()
        if settings.authorizationStatus == .notDetermined {
            _ = try? await center.requestAuthorization(options: [.alert, .sound, .badge])
            settings = await center.notificationSettings()
        }
        allowed = [.authorized, .provisional, .ephemeral].contains(settings.authorizationStatus)
        if allowed == true { UIApplication.shared.registerForRemoteNotifications() }
    }

    /// Apple's answer, from the app delegate.
    func received(deviceToken data: Data) {
        deviceToken = data.map { String(format: "%02x", $0) }.joined()
        Task { await register() }
    }

    /// Hands the server the token.
    private func register() async {
        guard let api, let deviceToken, !shut, allowed == true else { return }
        let key = "\(server)|\(deviceToken)"
        // Once a launch is enough, and no less: the server may have lost its
        // list since, and the token is only good while it is on it.
        if registered == key { return }
        #if DEBUG
        let environment = "sandbox"
        #else
        let environment = "production"
        #endif
        do {
            serverPushes = try await api.register(device: deviceToken, environment: environment, name: UIDevice.current.name)
            registered = key
        } catch let error as APIError where error.status == 404 {
            // A server from before it could push.
            serverPushes = false
            registered = key
        } catch {
            // Tried again with the next load.
        }
    }

    private func unregister() async {
        guard let api, let deviceToken else { return }
        await api.unregister(device: deviceToken)
        registered = nil
        serverPushes = nil
    }

    /// What the server's box says about notifications, in a line.
    var pushSummary: String {
        if allowed == false { return String(localized: "Notifications are off for gift in Settings.") }
        if (status?.push ?? serverPushes) == false {
            return String(localized: "This server has no push key yet, so notifications only show here. See ios/README.md.")
        }
        if deviceToken == nil { return String(localized: "Waiting for Apple's push service…") }
        return String(localized: "Notifications are pushed to this iPhone.")
    }
}
