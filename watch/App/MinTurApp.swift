import SwiftUI
import WatchKit
import UserNotifications

@main
struct MinTurApp: App {
    @WKApplicationDelegateAdaptor private var delegate: AppDelegate
    @State private var model = AppModel()
    private let notifications = NotificationDelegate()

    init() {
        UNUserNotificationCenter.current().delegate = notifications
        StopAlerts.registerCategory()
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .onAppear { notifications.model = model }
        }
        // Klockans egen notis (appen stängd): stor station och spår, med OK-knappen under
        WKNotificationScene(controller: AlertNotificationController.self, category: StopAlerts.category)
    }
}
