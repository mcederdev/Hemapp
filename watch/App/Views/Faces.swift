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
    var showTitle = true      // av när tågnumret redan står uppe bredvid klockan (följt tåg)

    var body: some View {
        switch (face, scene) {
        case (_, .station(let m, _)) where m.phase == .final:
            FinalCountdown(moment: m)
        case (.instrument, .trip(let s, let t)): InstrumentTrip(status: s, target: t, now: now, showTitle: showTitle)
        case (.instrument, .station(let m, let s)): InstrumentStation(moment: m, status: s)
        case (.instrument, .rest(let b, let leg)): InstrumentBreak(rest: b, leg: leg, now: now)
        case (.minimal, .trip(let s, let t)): MinimalTrip(status: s, target: t, now: now)
        case (.minimal, .station(let m, _)): MinimalStation(moment: m)
        case (.minimal, .rest(let b, let leg)): MinimalBreak(rest: b, leg: leg, now: now)
        case (.standard, .trip(let s, _)):
            VStack(alignment: .leading, spacing: 4) { StatusBody(status: s, showTitle: showTitle); AheadView(status: s) }
        case (.standard, .station(let m, let s)): StationView(moment: m, status: s, showTitle: showTitle)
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

/// Mätaren med text i mitten: rubrik, stor siffra, enhet och en rad under
private struct DialStack<Below: View>: View {
    var lit: Int
    var color: Color = .orange
    var title: String
    var number: String
    var unit: String
    @ViewBuilder var below: Below

    var body: some View {
        ZStack {
            Dial(lit: lit, color: color)
            VStack(spacing: -2) {
                Text(title).font(.footnote.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.6)
                Text(number)
                    .font(.system(size: 44, weight: .semibold, design: .rounded)).monospacedDigit()
                    .lineLimit(1).minimumScaleFactor(0.5)
                    .contentTransition(.numericText(countsDown: true))
                Text(unit).font(.caption2).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.7)
                below
            }
            .padding(.horizontal, 22)   // innanför strecken
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

struct InstrumentTrip: View {
    var status: TrainStatus
    var target: FaceLogic.Target
    var now: Date
    var showTitle = true

    var body: some View {
        let m = FaceLogic.minutesLeft(to: target.time, now: now)
        VStack(spacing: 0) {
            HStack(spacing: 4) {
                if showTitle { Text(status.train).font(.headline.weight(.bold).monospacedDigit()).foregroundStyle(.orange) }
                if Display.warning(status) != nil {
                    Image(systemName: "exclamationmark.triangle.fill").font(.footnote).foregroundStyle(.orange)
                        .accessibilityLabel("Störning längre fram")
                }
                Spacer(minLength: 0)
            }
            DialStack(lit: FaceLogic.litTicks(m), title: target.stop.name, number: FaceLogic.bigNumber(m),
                      unit: target.stop.exchangeText ?? (target.isDeparture ? "min till avgång" : "minuter")) {
                if let d = FaceLogic.delayShort(status.delayMinutes) {
                    Text(d).font(.footnote.weight(.bold).monospacedDigit()).foregroundStyle(status.delayMinutes > 0 ? .red : .green)
                }
            }
            HStack {
                if let track = target.stop.track {
                    Text("\(target.stop.isTrackChanged ? "Nytt spår" : "Spår") \(track)")
                        .foregroundStyle(target.stop.isTrackChanged ? .orange : .primary)
                }
                Spacer(minLength: 2)
                if let side = target.stop.sideText { Text(side).fontWeight(.bold) }
            }
            .font(.footnote.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7)
            .padding(.horizontal, 10)   // fri från klockans rundade hörn
            if let w = target.stop.shortPlatformText { ShortPlatformTag(text: w).padding(.horizontal, 10) }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(target.stop.name) om \(m) minuter, \(Display.delayText(status.delayMinutes))"
                            + (target.stop.track.map { ", spår \($0)" } ?? "") + target.stop.sideLabel
                            + (target.stop.shortPlatformText.map { ", \($0)" } ?? ""))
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
        VStack(spacing: 0) {
            HStack {
                Text(soon ? "Dags att gå" : (rest.kind == "disp" ? "Disp" : "Rast"))
                    .font(.headline.weight(.bold)).foregroundStyle(.orange)
                Spacer(minLength: 0)
            }
            DialStack(lit: FaceLogic.litTicks(m), title: "Gå \(Display.time(rest.leaveAt))",
                      number: FaceLogic.bigNumber(m), unit: "minuter") {
                if let late = rest.lateMinutes, late > 0 {
                    Text("−\(late) min, sen").font(.caption2.weight(.semibold)).foregroundStyle(.red)
                        .lineLimit(1).minimumScaleFactor(0.7)
                }
            }
            HStack {
                Text(rest.nextTrain).fontWeight(.bold).monospacedDigit()
                Text(Display.time(leg.flatMap { BreakLogic.boarding($0).time } ?? rest.nextDep))
                    .foregroundStyle(.secondary).monospacedDigit()
                Spacer(minLength: 2)
                if let s = leg?.status {
                    if s.state == .canceled { Text("Inställt").foregroundStyle(.red) }
                    else { Text(Display.delayText(s.delayMinutes)).foregroundStyle(s.delayMinutes > 0 ? .red : .primary) }
                }
            }
            .font(.footnote.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7)
            .padding(.horizontal, 10)
            if let order = leg?.carOrder, leg?.status?.state != .canceled {
                CarOrderStrip(order: order, height: 18, label: false).padding(.top, 1)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: - B. Avskalad

/// Den stora tunna siffran
private func bigLight(_ text: String) -> some View {
    Text(text)
        .font(.system(size: 92, weight: .light)).monospacedDigit()
        .lineLimit(1).minimumScaleFactor(0.4)
        .contentTransition(.numericText(countsDown: true))
        .frame(maxWidth: .infinity, maxHeight: .infinity)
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
                .font(.title3.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.6)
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
                case .overdue: BigTimer(target: moment.target, up: true, size: 72, weight: .light, design: .default)
                        .foregroundStyle(.red).frame(maxWidth: .infinity, maxHeight: .infinity)
                default: BigTimer(target: moment.target, size: 72, weight: .light, design: .default)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
            if let word = FaceLogic.sideWord(side) {
                Text(word).font(.title3.weight(.semibold))
                Text([moment.stop.name, moment.stop.track.map { "spår \($0)" }].compactMap { $0 }.joined(separator: ", "))
                    .font(.callout).foregroundStyle(moment.stop.isTrackChanged ? .orange : .secondary)
                    .lineLimit(1).minimumScaleFactor(0.6)
            } else {
                Text(moment.stop.name).font(.title3.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.6)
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
            Text("Gå \(Display.time(rest.leaveAt))").font(.title3.weight(.semibold))
                .foregroundStyle(soon ? .orange : .primary)
            // Nästa tåg visas bara när det är sent eller inställt
            if let s = leg?.status, s.state == .canceled || s.delayMinutes > 0 {
                Text("\(rest.nextTrain) \(s.state == .canceled ? "inställt" : Display.delayText(s.delayMinutes))")
                    .font(.callout.weight(.semibold)).foregroundStyle(.red).lineLimit(1).minimumScaleFactor(0.7)
            } else {
                Text(soon ? "Dags att gå" : (rest.kind == "disp" ? "Disp" : "Rast")).font(.callout).foregroundStyle(.secondary)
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
