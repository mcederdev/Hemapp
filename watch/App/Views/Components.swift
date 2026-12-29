import SwiftUI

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
    var compact = false   // turens kort: kort text, centrerad och indragen från hörnen och sidprickarna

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
            .frame(maxWidth: .infinity, alignment: compact ? .center : .leading)
            .padding(.horizontal, compact ? 16 : 0)
            }
        }
    }

    private func text(stale: Bool, now: Date) -> String {
        let at = fetchedAt.map { Display.time($0) } ?? "–"
        if error == .offline { return "Inget nät · \(at)" }
        if stale { return compact ? "Gammal · \(at)" : "Gammal · \(at), \(Freshness.ageText(fetchedAt, now: now))" }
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
