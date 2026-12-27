import Foundation
import UserNotifications

// Lokala notiser 5 minuter före uppehåll. Klockan vibrerar och visar notisen även när appen inte är framme.
@MainActor
enum StopAlerts {
    static let prefix = "stop|"

    static func requestPermission() async {
        _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
    }

    /// Tar bort gamla påminnelser och lägger in nya för tåget som visas
    static func schedule(_ status: TrainStatus?, until endSig: String?, enabled: Bool) async {
        let center = UNUserNotificationCenter.current()
        let old = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix(prefix) }
        center.removePendingNotificationRequests(withIdentifiers: old)
        guard enabled else { return }
        var settings = await center.notificationSettings()
        // Påminnelsen är på från början: fråga om lov första gången det finns något att påminna om
        if settings.authorizationStatus == .notDetermined {
            await requestPermission()
            settings = await center.notificationSettings()
        }
        guard settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional else { return }
        let now = Date()
        for a in AlertPlan.plan(status, until: endSig, now: now) {
            let content = UNMutableNotificationContent()
            content.title = a.title
            content.body = a.body
            content.sound = .default
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, a.fireAt.timeIntervalSince(now)), repeats: false)
            try? await center.add(UNNotificationRequest(identifier: a.id, content: content, trigger: trigger))
        }
    }
}

/// Visar påminnelsen även när appen är öppen
final class NotificationDelegate: NSObject, UNUserNotificationCenterDelegate {
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .sound]
    }
}
