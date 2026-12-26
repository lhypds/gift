import UIKit
import UserNotifications

/// What the system tells an app and not a view: the token for Apple's push
/// service, and a notification arriving or being pressed.
final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        // Asked for at every launch once it is allowed: the token can change.
        Task { @MainActor in
            if GiftModel.shared.isConnected { await GiftModel.shared.askToNotify() }
        }
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        Task { @MainActor in GiftModel.shared.received(deviceToken: deviceToken) }
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        // No token: the app still shows the list, nothing is pushed.
        NSLog("gift: no push token: \(error.localizedDescription)")
    }

    /// One arriving while the app is in front: shown as a banner all the
    /// same, and the list asked for again so that it is in it.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        Task { @MainActor in await GiftModel.shared.load() }
        return [.banner, .list, .sound]
    }

    /// One pressed: the app opens on the list it is in.
    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        Task { @MainActor in await GiftModel.shared.load() }
    }
}
