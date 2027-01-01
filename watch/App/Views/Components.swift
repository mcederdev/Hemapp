import SwiftUI
import WatchKit

/// Var klockslaget uppe till höger sitter, som del av skärmens höjd. Uppmätt i simulatorn på 42 och 46 mm.
@MainActor enum ClockArea {
    private static let screen = WKInterfaceDevice.current().screenBounds.height
    static let center = screen * 0.103
    static let bottom = screen * 0.127
}

extension View {
    /// Låter ett kort börja direkt under klockslaget. Systemet håller annars plats för en verktygsrad
    /// (drygt 20 punkter tomt), även när den är dold.
    @MainActor func startsBelowClock() -> some View {
        frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .padding(.top, ClockArea.bottom)
            .ignoresSafeArea(.container, edges: .top)
    }
}

struct DelayBadge: View {
    var minutes: Int
    var state: TrainState
    var body: some View {
        if state == .canceled {
            EmptyView()
        } else {
            Text(Display.delayText(minutes))
                .font(.body.weight(.bold).monospacedDigit())
                .foregroundStyle(color)
                .contentTransition(.numericText())
        }
    }
    private var color: Color {
        switch Display.delayLevel(minutes) {
        case .onTime, .early: return .green
        case .late, .veryLate: return .red   // sen = röd, i tid eller före = grön (Magnus)
        }
    }
}

/// När uppgifterna hämtades. Efter 2 minuter markeras de tydligt som gamla.
struct FreshnessLine: View {
    var fetchedAt: Date?
    var error: FetchError?
    var compact = false   // turens kort: kort text, står uppe till höger bredvid tågnumret

    var body: some View {
        TimelineView(.periodic(from: .now, by: 10)) { context in
            let stale = Freshness.isStale(fetchedAt, now: context.date)
            // Syns bara när något är fel: gamla uppgifter (över 2 min) eller inget nät
            if stale || error != nil {
            HStack(spacing: 3) {
                if error == .offline { Image(systemName: "wifi.slash") }
                else if stale { Image(systemName: "clock.badge.exclamationmark") }
                Text(text(stale: stale, now: context.date))
            }
            .font(.caption2.weight(stale ? .semibold : .regular))
            .foregroundStyle(stale || error != nil ? .orange : .secondary)
            .lineLimit(1).minimumScaleFactor(0.7)
            .frame(maxWidth: compact ? nil : .infinity, alignment: .leading)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(label(stale: stale, now: context.date))
            }
        }
    }

    private func text(stale: Bool, now: Date) -> String {
        let at = fetchedAt.map { Display.time($0) } ?? "–"
        // Kompakt (turens kort): bara ikonen och klockslaget, så att den får plats bredvid tågnumret även på 42 mm
        if error == .offline { return compact ? at : "Inget nät · \(at)" }
        if stale { return compact ? at : "Gammal · \(at), \(Freshness.ageText(fetchedAt, now: now))" }
        return "Hämtat \(at)"
    }

    private func label(stale: Bool, now: Date) -> String {
        let at = fetchedAt.map { Display.time($0) } ?? "okänd tid"
        if error == .offline { return "Inget nät, senast \(at)" }
        if stale { return "Gamla uppgifter från \(at)" }
        return "Hämtat \(at)"
    }
}

struct StateDot: View {
    var status: TrainStatus
    var body: some View {
        let (icon, color): (String, Color) = {
            switch status.state {
            case .running: return ("tram.fill", .green)
            case .atStation: return ("pause.circle.fill", .green)
            case .notDeparted: return ("clock", .secondary)
            case .arrived: return ("checkmark.circle", .secondary)
            case .canceled: return ("xmark.circle.fill", .red)
            case .unknown: return ("questionmark.circle", .secondary)
            }
        }()
        HStack(spacing: 3) {
            Image(systemName: icon).foregroundStyle(color)
            if status.state != .canceled, status.delayMinutes != 0 {
                Text(Display.delayText(status.delayMinutes)).font(.caption2.monospacedDigit())
                    .foregroundStyle(status.delayMinutes >= 1 ? .red : .green)
            }
        }
    }
}

struct MessageView: View {
    var icon: String
    var title: String
    var text: String? = nil
    var body: some View {
        ScrollView {
            VStack(spacing: 8) {
                Image(systemName: icon).font(.title2).foregroundStyle(.secondary)
                Text(title).font(.headline).multilineTextAlignment(.center)
                if let text { Text(text).font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center) }
            }
            .frame(maxWidth: .infinity)
        }
    }
}

struct LoadingView: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            RoundedRectangle(cornerRadius: 6).fill(.quaternary).frame(width: 110, height: 18)
            RoundedRectangle(cornerRadius: 6).fill(.quaternary).frame(width: 140, height: 12)
            RoundedRectangle(cornerRadius: 12).fill(.quaternary).frame(height: 70)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityLabel("Hämtar")
    }
}
