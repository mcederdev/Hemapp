import Foundation
import UserNotifications
import WatchKit

// Lokala notiser 6 minuter före uppehåll (se AlertPlan för när servern skickar i stället).
// Klockan vibrerar och visar notisen även när appen inte är framme, och utan nät.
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
        center.removePendingNotificationRequests(withIdentifiers: ids(key))
        center.removeDeliveredNotifications(withIdentifiers: ids(key))
    }

    /// Notisen och dess upprepningar
    private static func ids(_ key: String) -> [String] { [key] + AlertPlan.repeats.indices.map { "\(key)#\($0 + 2)" } }

    /// Notiserna som klockan själv har lagt för uppehåll (se AlertPlan.nowArmed)
    static var armed: [String: ArmedAlert] {
        get { Store.load([String: ArmedAlert].self, key: Store.Key.armed) ?? [:] }
        set { Store.save(newValue, key: Store.Key.armed) }
    }

    /// Lägger påminnelser för tåget som visas och för rasterna, och tar sedan bort dem som inte gäller längre.
    /// Nya ersätter gamla med samma id, så att inget försvinner om klockan pausar appen mitt i.
    static func schedule(_ stops: [PlannedAlert], breaks: [PlannedAlert], train: String?) async {
        let center = UNUserNotificationCenter.current()
        var done: [PlannedAlert] = []
        if !stops.isEmpty || !breaks.isEmpty {
            var settings = await center.notificationSettings()
            // Påminnelsen är på från början: fråga om lov första gången det finns något att påminna om
            if settings.authorizationStatus == .notDetermined {
                await requestPermission()
                settings = await center.notificationSettings()
            }
            if settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional {
                for a in stops + breaks where await add(a, train: train) { done.append(a) }
            }
        }
        // Har en notis redan gått ligger dess upprepningar kvar tills jag trycker OK
        let now = AlertPlan.nowArmed(armed, scheduled: done)
        armed = now
        let keep = Set((done.map(\.id) + now.keys).filter { !acked.contains($0) }.flatMap(ids))
        let old = await center.pendingNotificationRequests().map(\.identifier).filter { ($0.hasPrefix(prefix) || $0.hasPrefix("stop|")) && !keep.contains($0) }
        center.removePendingNotificationRequests(withIdentifiers: old)
    }

    /// Lägger en notis, och för uppehåll också upprepningarna. Svarar om den blev lagd.
    private static func add(_ a: PlannedAlert, train: String?) async -> Bool {
        let isStop = !a.id.hasPrefix(AlertPlan.breakPrefix)
        let times = [a.fireAt] + (isStop && a.eta != nil ? AlertPlan.repeats.map { a.fireAt.addingTimeInterval($0) } : [])
        for (id, at) in zip(ids(a.id), times) {
            if isStop && acked.contains(a.id) { return false }   // OK medan vi lade om
            let content = UNMutableNotificationContent()
            content.title = a.eta.map { AlertPlan.title(a.name ?? "", $0, at: at) } ?? a.title
            content.body = a.body
            content.sound = .default
            content.threadIdentifier = "mintur"
            // Uppehåll ska kvitteras med OK. "Dags att gå" vibrerar bara en gång.
            if isStop {
                content.categoryIdentifier = category
                if let train { content.subtitle = "Tåg \(train)" }
            }
            content.interruptionLevel = .timeSensitive
            content.userInfo = ["key": a.id]
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, at.timeIntervalSinceNow), repeats: false)
            do { try await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: content, trigger: trigger)) }
            catch { if id == a.id { return false } }
        }
        return true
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
        // En försenad notis för ett uppehåll jag redan har tryckt OK på visas inte
        if await StopAlerts.acked.contains(info.id) { return [] }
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
