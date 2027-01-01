import Foundation
import UserNotifications
import WatchKit

// Lokala notiser drygt 5 minuter före uppehåll, också som reserv när servern skickar push. Klockan vibrerar och visar notisen även när appen inte är framme.
@MainActor
enum StopAlerts {
    static let prefix = "local|"
    static let category = "MINTUR_ALERT"

    /// Notistypen med en OK-knapp. Registreras vid start.
    static func registerCategory() {
        let ok = UNNotificationAction(identifier: "OK", title: "OK", options: [])
        let cat = UNNotificationCategory(identifier: category, actions: [ok], intentIdentifiers: [], options: [.customDismissAction])
        UNUserNotificationCenter.current().setNotificationCategories([cat])
    }

    static func requestPermission() async {
        _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
    }

    /// Notiser jag har tryckt OK på. De läggs inte ut igen när påminnelserna läggs om.
    static var acked: Set<String> { Set(UserDefaults.standard.stringArray(forKey: Store.Key.acked) ?? []) }

    static func markAcked(_ key: String) {
        let old = (UserDefaults.standard.stringArray(forKey: Store.Key.acked) ?? []).filter { $0 != key }
        UserDefaults.standard.set(Array((old + [key]).suffix(50)), forKey: Store.Key.acked)
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [key])
        center.removeDeliveredNotifications(withIdentifiers: [key])
    }

    /// Tar bort gamla påminnelser och lägger in nya för tåget som visas och för rasterna
    static func schedule(_ stops: [PlannedAlert], breaks: [PlannedAlert], train: String?) async {
        let center = UNUserNotificationCenter.current()
        let old = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix(prefix) || $0.hasPrefix("stop|") }   // stop| = äldre version
        center.removePendingNotificationRequests(withIdentifiers: old)
        guard !stops.isEmpty || !breaks.isEmpty else { return }
        var settings = await center.notificationSettings()
        // Påminnelsen är på från början: fråga om lov första gången det finns något att påminna om
        if settings.authorizationStatus == .notDetermined {
            await requestPermission()
            settings = await center.notificationSettings()
        }
        guard settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional else { return }
        let now = Date()
        for a in stops + breaks {
            let isStop = !a.id.hasPrefix(AlertPlan.breakPrefix)
            let content = UNMutableNotificationContent()
            content.title = a.title
            content.body = a.body
            content.sound = .default
            // Uppehåll ska kvitteras med OK. "Dags att gå" vibrerar bara en gång.
            if isStop {
                content.categoryIdentifier = category
                if let train { content.subtitle = "Tåg \(train)" }
            }
            content.interruptionLevel = .timeSensitive
            content.userInfo = ["key": a.id]
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, a.fireAt.timeIntervalSince(now)), repeats: false)
            try? await center.add(UNNotificationRequest(identifier: a.id, content: content, trigger: trigger))
        }
    }
}

/// En varning att visa i appen över hela skärmen, tills jag trycker OK
struct AlertInfo: Identifiable, Equatable {
    var id: String          // notisens nyckel
    var title: String
    var subtitle: String
    var body: String

    init(_ content: UNNotificationContent, id: String) {
        self.id = (content.userInfo["key"] as? String) ?? id
        title = content.title
        subtitle = content.subtitle
        body = content.body
    }
}

/// Appen öppen: varningen visas över hela skärmen i appen. Appen stängd: klockans notis med OK-knapp.
/// OK (eller att öppna notisen) talar om för servern att jag har sett den, så att den inte upprepas.
final class NotificationDelegate: NSObject, UNUserNotificationCenterDelegate {
    weak var model: AppModel?

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        let content = notification.request.content
        guard content.categoryIdentifier == StopAlerts.category else { return [.banner, .sound] }
        let info = AlertInfo(content, id: notification.request.identifier)
        return await MainActor.run {
            model?.alert = info
            // Handleden nere: appen ligger framme men är inte aktiv. Då ska klockan själv visa notisen och vibrera.
            guard WKApplication.shared().applicationState == .active else { return [.banner, .list, .sound] }
            WKInterfaceDevice.current().play(.notification)
            return [.sound]
        }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let content = response.notification.request.content
        guard content.categoryIdentifier == StopAlerts.category else { return }
        let key = (content.userInfo["key"] as? String) ?? response.notification.request.identifier
        await MainActor.run { if model?.alert?.id == key { model?.alert = nil } }
        await Push.ack(key)
    }
}
