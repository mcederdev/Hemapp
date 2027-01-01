import SwiftUI
import WatchKit

// Stationen: från notisen 5 min före ankomst tills tåget har avgått.
struct StationView: View {
    var moment: StationMoment
    var status: TrainStatus
    var showTitle = true

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            if showTitle { TrainPill(status: status) }
            if moment.phase == .final {
                FinalCountdown(moment: moment)
            } else {
                // Får inte allt plats är det raden om nästa station som ryker, inte nedräkningen.
                ViewThatFits(in: .vertical) {
                    normal(showNext: true)
                    normal(showNext: false)
                    normal(showNext: false, slim: true)   // sist: rutan utan "Uppehåll …" (på väg in)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        .onChange(of: moment.phase) { _, phase in
            if phase == .final { WKInterfaceDevice.current().play(.notification) }
        }
    }

    private func normal(showNext: Bool, slim: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(caption).font(.caption2).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.8)
            Group {
                switch moment.phase {
                case .arriving: BigTimer(target: moment.target)
                case .due: big("Nu")
                case .now: big("Nu")
                case .overdue: BigTimer(target: moment.target, up: true).foregroundStyle(.red)
                default: BigTimer(target: moment.target).foregroundStyle(.green)
                }
            }
            .layoutPriority(1)
            if isDeparture {
                HStack(spacing: 4) {
                    Text("Avg \(Display.time(moment.target))")
                    if let t = moment.technical { Text("· teknisk \(Display.time(t))").foregroundStyle(.orange) }
                }
                .font(.caption.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7)
            }
            Spacer(minLength: 2)
            box(slim: slim)
            // Kort plattform: viktigt på väg in, så att tåget stannar rätt
            if !isDeparture, let w = moment.stop.shortPlatformText { ShortPlatformTag(text: w).padding(.horizontal, 10) }
            if showNext, isDeparture, let name = moment.nextName {
                Text("Sedan \(name) \(Display.time(moment.nextTime))")
                    .font(.caption2).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.7)
                    .padding(.horizontal, 10)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func big(_ text: String) -> some View {
        Text(text).font(.system(size: 44, weight: .bold, design: .rounded))
    }

    private var isDeparture: Bool { moment.phase != .arriving && moment.phase != .due }

    private var caption: String {
        switch moment.phase {
        case .arriving: return "\(moment.stop.name) om"
        case .due: return "Ankommer \(moment.stop.name)"
        case .departing, .final: return "Avgång om"
        case .now: return "Avgång"
        case .overdue: return "Sen avgång"
        }
    }

    private func exchange(_ text: String) -> some View {
        Text(text).font(.caption2.weight(.semibold)).foregroundStyle(.cyan).lineLimit(1).minimumScaleFactor(0.7)
    }

    private func box(slim: Bool) -> some View {
        HStack(spacing: 4) {
            VStack(alignment: .leading, spacing: 1) {
                if isDeparture {
                    Text(moment.stop.name).font(.footnote.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7)
                    if let x = moment.stop.exchangeText {
                        exchange(x)
                    } else if let a = moment.stop.arrival, let at = a.actual, let planned = a.planned {
                        let late = Int(at.timeIntervalSince(planned) / 60)
                        Text("Kom \(Display.time(at)), \(late == 0 ? "i tid" : Display.delayText(late))")
                            .font(.caption2).foregroundStyle(late > 0 ? .red : .green).lineLimit(1).minimumScaleFactor(0.7)
                    }
                } else {
                    let late = Display.isLate(StopTime(planned: moment.stop.arrival?.planned, estimated: moment.target))
                    Text("Ank \(Display.time(moment.target))").font(.footnote.weight(.semibold)).foregroundStyle(late ? .red : .primary)
                    if let x = moment.stop.exchangeText {
                        // Ersätter raden "Uppehåll …", så att rutan inte blir högre
                        if let d = moment.shownDeparture { Text("Avg \(Display.time(d))").font(.footnote.weight(.semibold)) }
                        exchange(x)
                    } else if let dwell = moment.dwellMinutes {
                        Text("Avg \(Display.time(moment.shownDeparture))").font(.footnote.weight(.semibold))
                        if !slim { Text("Uppehåll \(dwell) min").font(.caption2).foregroundStyle(.secondary) }
                    } else {
                        Text("Du kliver av här").font(.caption2).foregroundStyle(.secondary)
                    }
                }
            }
            Spacer(minLength: 2)
            if let track = moment.stop.track {
                VStack(spacing: -2) {
                    Text(moment.stop.isTrackChanged ? "Nytt spår" : "Spår").font(.caption2.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.6)
                    Text(track).font(.system(size: 28, weight: .bold, design: .rounded)).lineLimit(1).minimumScaleFactor(0.5)
                    if let side = moment.stop.sideText { SideTag(text: side) }
                }
                .foregroundStyle(moment.stop.isTrackChanged ? .orange : .primary)
            }
        }
        .padding(.horizontal, 10).padding(.vertical, 5)
        .background(.quaternary, in: RoundedRectangle(cornerRadius: 12))
    }
}

/// Sista 30 sekunderna före avgång. Vit och inte grön, så att den aldrig liknar ett körbesked.
/// Samma i alla urtavlor.
struct FinalCountdown: View {
    var moment: StationMoment

    var body: some View {
        VStack(spacing: 0) {
            Text("Avgång om").font(.footnote.weight(.semibold))
            BigTimer(target: moment.target, size: 56)
            Text([Display.time(moment.target), moment.stop.track.map { "spår \($0)" }].compactMap { $0 }.joined(separator: " · "))
                .font(.footnote.weight(.semibold))
        }
        .multilineTextAlignment(.center)
        .foregroundStyle(.black)
        .frame(maxWidth: .infinity, minHeight: 120, maxHeight: .infinity)
        .background(.white, in: RoundedRectangle(cornerRadius: 18))
    }
}
