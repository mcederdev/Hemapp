import SwiftUI

// Urtavlorna Instrument (A) och Avskalad (B). Ordinarie är dagens vyer (NowCard, StationView, BreakView).
// Varje urtavla har tre lägen: under resan, inför uppehållet (från notisen 5 min före) och rast.
// Sista 30 sekunderna före avgång är samma vita ruta i alla tre, aldrig grön.

/// Vad urtavlan visar just nu
enum FaceScene {
    case trip(TrainStatus, FaceLogic.Target)
    case station(StationMoment, TrainStatus)
    case rest(Break, Leg?)
}

struct FaceSceneView: View {
    var face: WatchFace
    var scene: FaceScene
    var now: Date

    var body: some View {
        switch (face, scene) {
        case (_, .station(let m, _)) where m.phase == .final:
            FinalCountdown(moment: m)
        case (.instrument, .trip(let s, let t)): InstrumentTrip(status: s, target: t, now: now)
        case (.instrument, .station(let m, let s)): InstrumentStation(moment: m, status: s)
        case (.instrument, .rest(let b, let leg)): InstrumentBreak(rest: b, leg: leg, now: now)
        case (.minimal, .trip(let s, let t)): MinimalTrip(status: s, target: t, now: now)
        case (.minimal, .station(let m, _)): MinimalStation(moment: m)
        case (.minimal, .rest(let b, let leg)): MinimalBreak(rest: b, leg: leg, now: now)
        case (.standard, .trip(let s, _)):
            VStack(alignment: .leading, spacing: 4) { StatusBody(status: s); AheadView(status: s) }
        case (.standard, .station(let m, let s)): StationView(moment: m, status: s)
        case (.standard, .rest(let b, let leg)): BreakView(rest: b, leg: leg, now: now)
        }
    }
}

// MARK: - A. Instrument

/// Mätaren: 60 streck runt om, en timme. De tända är minuterna kvar.
struct Dial: View {
    var lit: Int
    var color: Color = .orange

    var body: some View {
        Canvas { ctx, size in
            let r = min(size.width, size.height) / 2
            let c = CGPoint(x: size.width / 2, y: size.height / 2)
            for i in 0..<60 {
                let big = i % 5 == 0
                let len = r * (big ? 0.17 : 0.12)
                let a = Double(i) / 60 * 2 * .pi - .pi / 2
                var p = Path()
                p.move(to: CGPoint(x: c.x + cos(a) * (r - len), y: c.y + sin(a) * (r - len)))
                p.addLine(to: CGPoint(x: c.x + cos(a) * (r - 1.5), y: c.y + sin(a) * (r - 1.5)))
                ctx.stroke(p, with: .color(i < lit ? color : Color(white: 0.25)),
                           style: StrokeStyle(lineWidth: big ? 3 : 1.8, lineCap: .round))
            }
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

/// Mätaren med text i mitten: rubrik, stor siffra, enhet och en rad under.
/// Ringen ligger överst och är så stor som ytan och hörntexterna tillåter.
private struct DialStack<Below: View>: View {
    var lit: Int
    var color: Color = .orange
    var title: String
    var number: String
    var unit: String
    var unitIsWarning = false  // kort plattform: enhetsraden blir en röd varning
    var corner: CGSize        // plats som texterna i de nedre hörnen behöver
    @ViewBuilder var below: Below

    var body: some View {
        GeometryReader { g in
            let r = FaceLogic.dialRadius(in: g.size, corner: corner)
            ZStack {
                Dial(lit: lit, color: color)
                VStack(spacing: -2) {
                    Text(title).font(.body.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.6)
                    Text(number)
                        .font(.system(size: max(10, r * 0.64), weight: .semibold, design: .rounded)).monospacedDigit()
                        .lineLimit(1).minimumScaleFactor(0.5)
                        .contentTransition(.numericText(countsDown: true))
                    Group {
                        if unitIsWarning {
                            Label(unit, systemImage: "exclamationmark.triangle.fill")
                                .font(.caption2.weight(.bold)).foregroundStyle(.red)
                        } else {
                            Text(unit).font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                    .lineLimit(1).minimumScaleFactor(0.6)
                    .id(unit)
                    .transition(.asymmetric(insertion: .opacity, removal: .identity))   // aldrig båda texterna samtidigt
                    below
                }
                .frame(width: r * 1.35)   // innanför strecken
            }
            .frame(width: r * 2, height: r * 2)
            .position(x: g.size.width / 2, y: r)
        }
    }
}

struct InstrumentTrip: View {
    var status: TrainStatus
    var target: FaceLogic.Target
    var now: Date
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let m = FaceLogic.minutesLeft(to: target.time, now: now)
        let changed = target.stop.isTrackChanged
        let unit = target.stop.exchangeText ?? (target.isDeparture ? "min till avgång" : "minuter")
        // Kort plattform: enhetsraden i ringen turas om med varningen, var tredje sekund (som farten i Ordinarie)
        let slot = Display.speedSlot(speed: unit, warning: target.isDeparture ? nil : target.stop.shortPlatformCompact,
                                     tick: Int(now.timeIntervalSinceReferenceDate / 3), still: reduceMotion)
        DialStack(lit: FaceLogic.litTicks(m), title: target.stop.name, number: FaceLogic.bigNumber(m),
                  unit: slot?.text ?? unit, unitIsWarning: slot?.isWarning ?? false,
                  corner: CGSize(width: 60, height: changed ? 33 : 17)) {
            if let d = FaceLogic.delayShort(status.delayMinutes) {
                Text(d).font(.footnote.weight(.bold).monospacedDigit()).foregroundStyle(status.delayMinutes > 0 ? .red : .green)
            }
        }
        // Spår och sida i hörnen nedanför ringen
        .overlay(alignment: .bottomLeading) {
            if let track = target.stop.track {
                Text(changed ? "Nytt spår\n\(track)" : "Spår \(track)")
                    .foregroundStyle(changed ? .orange : .primary)
                    .font(.footnote.weight(.semibold)).lineLimit(changed ? 2 : 1).minimumScaleFactor(0.7)
                    .frame(maxWidth: 52, alignment: .leading)
                    .padding(.leading, 8)   // fri från klockans rundade hörn
            }
        }
        .overlay(alignment: .bottomTrailing) {
            if let side = target.stop.sideText {
                Text(side).font(.footnote.weight(.bold)).lineLimit(1).padding(.trailing, 8)
            }
        }
        .overlay(alignment: .topLeading) {
            if Display.warning(status) != nil {
                Image(systemName: "exclamationmark.triangle.fill").font(.footnote).foregroundStyle(.orange)
                    .padding(.leading, 4)
            }
        }
        .animation(reduceMotion ? nil : .easeInOut(duration: 0.25), value: slot?.text)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(target.stop.name) om \(m) minuter, \(Display.delayText(status.delayMinutes))"
                            + (target.stop.track.map { changed ? ", nytt spår \($0)" : ", spår \($0)" } ?? "") + target.stop.sideLabel
                            + (target.stop.shortPlatformText.map { ", \($0)" } ?? "")
                            + (Display.warning(status).map { ", störning längre fram: \($0.title)" } ?? ""))
    }
}

struct InstrumentStation: View {
    var moment: StationMoment
    var status: TrainStatus

    var body: some View {
        HStack(spacing: 6) {
            // Dörrsidan som ett block till vänster. Grått när sidan inte är känd.
            let side = moment.stop.side
            RoundedRectangle(cornerRadius: 10)
                .fill(side == nil ? Color(white: 0.2) : .orange)
                .frame(width: 28)
                .overlay {
                    Text(side == "B" ? "Hö\nVä" : moment.stop.sideText ?? "–")
                        .font(.footnote.weight(.heavy)).foregroundStyle(side == nil ? .secondary : Color.black)
                        .multilineTextAlignment(.center).minimumScaleFactor(0.6)
                }
                .accessibilityLabel(FaceLogic.sideWord(side).map { "Dörrar \($0)" } ?? "Sida okänd")
            VStack(alignment: .leading, spacing: 2) {
                Text(moment.stop.name).font(.footnote.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7)
                if let w = moment.stop.shortPlatformText { ShortPlatformTag(text: w) }
                else { Text(caption).font(.caption2).foregroundStyle(.secondary).lineLimit(1) }
                counter.layoutPriority(1)
                Divider()
                HStack(alignment: .top) {
                    cell("Spår", moment.stop.track ?? "–", color: moment.stop.isTrackChanged ? .orange : .primary)
                    cell("Sent", FaceLogic.delayShort(status.delayMinutes) ?? "I tid", color: status.delayMinutes > 0 ? .red : .green)
                }
                HStack(alignment: .top) {
                    cell("Ankomst", Display.time(moment.stop.arrival?.best ?? (isDeparture ? nil : moment.target)))
                    cell("Avgång", Display.time(isDeparture ? moment.target : moment.shownDeparture))
                }
            }
        }
        .padding(.top, 4)
    }

    private var isDeparture: Bool { moment.phase != .arriving && moment.phase != .due }

    private var caption: String {
        switch moment.phase {
        case .arriving: return "Ankomst om"
        case .due: return "Ankommer"
        case .departing, .final: return "Avgång om"
        case .now: return "Avgång"
        case .overdue: return "Sen avgång"
        }
    }

    @ViewBuilder private var counter: some View {
        switch moment.phase {
        case .due, .now: Text("Nu").font(.system(size: 38, weight: .semibold, design: .rounded))
        case .overdue: BigTimer(target: moment.target, up: true, size: 38, weight: .semibold).foregroundStyle(.red)
        default: BigTimer(target: moment.target, size: 38, weight: .semibold)   // vit, aldrig grön före avgång
        }
    }

    private func cell(_ label: String, _ value: String, color: Color = .primary) -> some View {
        VStack(alignment: .leading, spacing: -1) {
            Text(label).font(.caption2).foregroundStyle(.secondary)
            Text(value).font(.headline.weight(.semibold).monospacedDigit()).foregroundStyle(color)
                .lineLimit(1).minimumScaleFactor(0.6)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct InstrumentBreak: View {
    var rest: Break
    var leg: Leg?
    var now: Date

    var body: some View {
        let m = FaceLogic.minutesLeft(to: rest.leaveAt, now: now)
        let soon = BreakLogic.isSoon(rest, now: now)
        DialStack(lit: FaceLogic.litTicks(m), title: "Gå \(Display.time(rest.leaveAt))",
                  number: FaceLogic.bigNumber(m), unit: "minuter", corner: CGSize(width: 54, height: 31)) {
            if let late = rest.lateMinutes, late > 0 {
                Text("−\(late) min, sen").font(.caption2.weight(.semibold)).foregroundStyle(.red)
                    .lineLimit(1).minimumScaleFactor(0.7)
            }
            // Nästa tågs vagnsordning inne i ringen, under siffran
            if let order = leg?.carOrder, leg?.status?.state != .canceled {
                CarOrderStrip(order: order, height: 18, label: false).padding(.top, 1)
            }
        }
        .foregroundStyle(soon ? .orange : .primary)
        // Nästa tåg i hörnen nedanför ringen
        .overlay(alignment: .bottomLeading) {
            VStack(alignment: .leading, spacing: -2) {
                Text(rest.nextTrain).fontWeight(.bold).monospacedDigit()
                Text(Display.time(leg.flatMap { BreakLogic.boarding($0).time } ?? rest.nextDep))
                    .foregroundStyle(.secondary).monospacedDigit()
            }
            .font(.footnote.weight(.semibold)).lineLimit(1)
            .padding(.leading, 8)
        }
        .overlay(alignment: .bottomTrailing) {
            if let s = leg?.status {
                Group {
                    if s.state == .canceled { Text("Inställt").foregroundStyle(.red) }
                    else { Text(FaceLogic.delayShort(s.delayMinutes) ?? "I tid").foregroundStyle(s.delayMinutes > 0 ? .red : .primary) }
                }
                .font(.footnote.weight(.semibold)).lineLimit(1)
                .padding(.trailing, 8)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: - B. Avskalad

/// Den stora tunna siffran. Fyller ytan ovanför raderna och ligger överst i den, direkt under klockslaget.
private func bigLight(_ text: String) -> some View {
    GeometryReader { g in
        let size = FaceLogic.digitSize(text, in: g.size)
        Text(text)
            .font(.system(size: size, weight: .light)).monospacedDigit()
            .lineLimit(1).minimumScaleFactor(0.3)
            .contentTransition(.numericText(countsDown: true))
            .frame(width: g.size.width, height: size * 1.3)
            // Siffrans överkant mot ytans överkant: teckenraden har annars luft ovanför siffrorna
            .position(x: g.size.width / 2, y: size * 0.355 - 3)   // uppmätt: siffran börjar då lika nära klockslaget som de andra urtavlorna
    }
}

struct MinimalTrip: View {
    var status: TrainStatus
    var target: FaceLogic.Target
    var now: Date

    var body: some View {
        let m = FaceLogic.minutesLeft(to: target.time, now: now)
        VStack(alignment: .leading, spacing: 0) {
            bigLight(FaceLogic.bigNumber(m))
            Text(target.isDeparture ? "\(status.train) från \(target.stop.name)" : target.stop.name)
                .font(.title2.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.6)
            HStack(spacing: 4) {
                Text(Display.time(target.time)).monospacedDigit().foregroundStyle(.secondary)
                if let x = target.stop.exchangeText { Text(x).foregroundStyle(.cyan).minimumScaleFactor(0.6) }
                Spacer(minLength: 2)
                // Förseningen syns bara när den finns
                if status.delayMinutes > 0 { Text("+\(status.delayMinutes)").monospacedDigit().foregroundStyle(.red) }
                if Display.warning(status) != nil {
                    Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange)
                        .accessibilityLabel("Störning längre fram")
                }
            }
            .font(.callout.weight(.semibold)).lineLimit(1)
            .padding(.bottom, 6)
        }
        .padding(.horizontal, 6)
        .accessibilityElement(children: .combine)
    }
}

struct MinimalStation: View {
    var moment: StationMoment

    var body: some View {
        let side = moment.stop.side
        VStack(alignment: .leading, spacing: 0) {
            Group {
                switch moment.phase {
                case .due, .now: bigLight("Nu")
                case .overdue: timer(up: true).foregroundStyle(.red)
                default: timer(up: false)
                }
            }
            if let word = FaceLogic.sideWord(side) {
                Text(word).font(.largeTitle.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.5)
                Text([moment.stop.name, moment.stop.track.map { "spår \($0)" }].compactMap { $0 }.joined(separator: ", "))
                    .font(.callout).foregroundStyle(moment.stop.isTrackChanged ? .orange : .secondary)
                    .lineLimit(1).minimumScaleFactor(0.6)
            } else {
                Text(moment.stop.name).font(.title2.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.6)
                if let track = moment.stop.track {
                    Text("\(moment.stop.isTrackChanged ? "Nytt spår" : "Spår") \(track)").font(.callout)
                        .foregroundStyle(moment.stop.isTrackChanged ? .orange : .secondary)
                }
            }
            if let w = moment.stop.shortPlatformText { ShortPlatformTag(text: w) }
        }
        .padding(.horizontal, 14)
        .padding(.bottom, 6)
        // Ljuslinjen på dörrsidan
        .overlay(alignment: .leading) { if side == "V" || side == "B" { light } }
        .overlay(alignment: .trailing) { if side == "H" || side == "B" { light } }
        .accessibilityElement(children: .combine)
    }

    /// Överst i ytan. Teckenraden har cirka 20 punkter luft ovanför siffrorna, därför flyttas den upp.
    private func timer(up: Bool) -> some View {
        BigTimer(target: moment.target, up: up, size: 80, weight: .light, design: .default)
            .offset(y: -14)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }

    private var light: some View {
        Capsule().fill(.white).frame(width: 5).padding(.vertical, 30).accessibilityHidden(true)
    }
}

struct MinimalBreak: View {
    var rest: Break
    var leg: Leg?
    var now: Date

    var body: some View {
        let m = FaceLogic.minutesLeft(to: rest.leaveAt, now: now)
        let soon = BreakLogic.isSoon(rest, now: now)
        VStack(alignment: .leading, spacing: 0) {
            bigLight(FaceLogic.bigNumber(m))
            Text("Gå \(Display.time(rest.leaveAt))").font(.title2.weight(.semibold))
                .foregroundStyle(soon ? .orange : .primary)
            // Nästa tåg visas bara när det är sent eller inställt. "Rast" står redan på klockans rad.
            if let s = leg?.status, s.state == .canceled || s.delayMinutes > 0 {
                Text("\(rest.nextTrain) \(s.state == .canceled ? "inställt" : Display.delayText(s.delayMinutes))")
                    .font(.callout.weight(.semibold)).foregroundStyle(.red).lineLimit(1).minimumScaleFactor(0.7)
            }
            if let order = leg?.carOrder, leg?.status?.state != .canceled {
                CarOrderStrip(order: order, height: 24, label: true).padding(.top, 2)
            }
        }
        .padding(.horizontal, 6)
        .padding(.bottom, 6)
        .accessibilityElement(children: .combine)
    }
}
