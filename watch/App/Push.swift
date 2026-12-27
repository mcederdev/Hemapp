import Foundation
import WatchKit
import UserNotifications

// Del 3: push från servern. Servern bevakar tågen varje minut och skickar notisen när tåget passerar
// driftplatsen 4–8 min före ett uppehåll (eller 5 min före beräknad ankomst), vid nytt spår och när förseningen ökar med 3 min.
// Klockan registrerar sig hos Apple och skickar push-adressen och tåget den följer till servern.
final class AppDelegate: NSObject, WKApplicationDelegate {
    func didRegisterForRemoteNotifications(withDeviceToken deviceToken: Data) {
        let hex = deviceToken.map { String(format: "%02x", $0) }.joined()
        Task { await Push.send(token: hex) }
    }

    func didFailToRegisterForRemoteNotificationsWithError(_ error: Error) {
        // Ingen push (t.ex. i simulatorn): klockans egna påminnelser gäller
    }
}

@MainActor
enum Push {
    /// Byggd från Xcode = Apples testmiljö, annars den riktiga
    static var environment: String {
        #if DEBUG
        "sandbox"
        #else
        "production"
        #endif
    }

    private static var client: APIClient? {
        guard let token = Keychain.read(), let url = APIClient.configuredURL else { return nil }
        return APIClient(baseURL: url, token: token)
    }

    /// Ber Apple om en push-adress. Svaret kommer i AppDelegate.
    static func register() async {
        let settings = await UNUserNotificationCenter.current().notificationSettings()
        guard settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional else { return }
        WKApplication.shared().registerForRemoteNotifications()
    }

    static func send(token: String) async {
        let on = UserDefaults.standard.object(forKey: Store.Key.stopAlerts) as? Bool ?? true
        try? await client?.registerPush(token: on ? token : nil, env: environment)
        try? await client?.follow(UserDefaults.standard.string(forKey: Store.Key.follow))
    }

    /// Påminnelserna avslagna: servern slutar pusha till klockan
    static func turnOff() async {
        try? await client?.registerPush(token: nil, env: environment)
    }

    /// OK på en notis från servern
    static func ack(_ key: String) async {
        guard !key.hasPrefix(StopAlerts.prefix) else { return }   // klockans egna påminnelser finns inte på servern
        try? await client?.ack(key)
    }

    static func follow(_ train: String?) async {
        try? await client?.follow(train)
    }
}
