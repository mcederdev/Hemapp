import SwiftUI
import WatchKit
import UserNotifications

// Varningen före ett uppehåll (eller nytt spår) över hela skärmen. Ligger kvar och vibrerar tills jag trycker OK.
struct AlertView: View {
    var info: AlertInfo
    var ok: () -> Void
    @State private var buzz = 0

    var body: some View {
        VStack(spacing: 6) {
            AlertContent(title: info.title, subtitle: info.subtitle, text: info.body)
            Button(action: ok) {
                Text("OK").font(.title3.weight(.bold)).frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.borderedProminent)
            .tint(.orange)
        }
        .padding(.horizontal, 4)
        // Vibrerar var 4:e sekund i högst en minut, tills jag trycker OK
        .task {
            while buzz < 15, !Task.isCancelled {
                WKInterfaceDevice.current().play(.notification)
                buzz += 1
                try? await Task.sleep(for: .seconds(4))
            }
        }
    }
}

/// Samma innehåll i appen och i klockans notis: station stort, tåg och spår under
struct AlertContent: View {
    var title: String
    var subtitle: String
    var text: String

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Label("Min tur", systemImage: "bell.badge.fill")
                .font(.caption2.weight(.semibold)).foregroundStyle(.orange)
            Text(title)
                .font(.title3.weight(.bold)).lineLimit(3).minimumScaleFactor(0.7)
            if !subtitle.isEmpty {
                Text(subtitle).font(.headline).foregroundStyle(.orange).lineLimit(1).minimumScaleFactor(0.7)
            }
            if !text.isEmpty {
                Text(text).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

/// Klockans långa notisvy för kategorin MINTUR_ALERT. Knappen OK läggs till av watchOS under vyn.
final class AlertNotificationController: WKUserNotificationHostingController<AlertContent> {
    private var content = AlertContent(title: "", subtitle: "", text: "")

    override var body: AlertContent { content }

    override func didReceive(_ notification: UNNotification) {
        let c = notification.request.content
        content = AlertContent(title: c.title, subtitle: c.subtitle, text: c.body)
    }
}
