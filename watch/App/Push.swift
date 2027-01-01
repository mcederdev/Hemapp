import Foundation
import WatchKit
import UserNotifications

// Del 3: push från servern. Servern bevakar tågen varje minut och skickar notisen 5 min före varje uppehåll,
// vid nytt spår och när tåget har tappat mer än 5 min.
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
        reported = nil   // ny koppling eller omstart: tala om igen vilka notiser klockan har lagt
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
        StopAlerts.markAcked(key)
        guard !key.hasPrefix(StopAlerts.prefix) else { return }   // klockans egna påminnelser finns inte på servern
        // Utan nät skulle servern upprepa notisen trots OK, så försök några gånger
        for wait in [0.0, 3, 8] {
            try? await Task.sleep(for: .seconds(wait))
            guard let client else { return }
            if (try? await client.ack(key)) != nil { return }
        }
    }

    private static var reported: [String: Date]?

    /// Talar om för servern vilka uppehåll klockan har lagt notiser för, när det har ändrats. Misslyckas det görs ett nytt försök vid nästa hämtning.
    static func report(_ armed: [String: ArmedAlert]) async {
        let now = armed.mapValues(\.eta)
        if let old = reported, Set(old.keys) == Set(now.keys), now.allSatisfy({ abs($0.value.timeIntervalSince(old[$0.key] ?? .distantPast)) < 60 }) { return }
        for wait in [0.0, 3] {   // servern skickar tidigast 30 s efter klockans gräns, så ett försök till hinner fram
            try? await Task.sleep(for: .seconds(wait))
            guard let client else { return }
            if (try? await client.armed(now)) != nil { reported = now; return }
        }
    }

    static func follow(_ train: String?) async {
        try? await client?.follow(train)
    }
}
