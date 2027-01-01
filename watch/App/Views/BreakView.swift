import SwiftUI

// Rasten: hur länge till, när jag måste gå och hur nästa tåg ligger till.
struct BreakView: View {
    var rest: Break
    var leg: Leg?        // nästa tåg, nil när det inte följs i turen (8xxxx)
    var now: Date

    var body: some View {
        let soon = BreakLogic.isSoon(rest, now: now)
        VStack(alignment: .leading, spacing: 2) {
            Text(soon ? "Dags att gå" : (rest.kind == "disp" ? "Disp" : "Rast"))
                .font(.headline).foregroundStyle(.orange)
            Text(soon ? "Gå om" : (rest.kind == "disp" ? "Kvar" : "Kvar av rasten"))
                .font(.caption2).foregroundStyle(.secondary)
            BigTimer(target: rest.leaveAt).foregroundStyle(soon ? .orange : .green)
            Text("Gå senast \(Display.time(rest.leaveAt))").font(.footnote.weight(.semibold))
            if let late = rest.lateMinutes, late > 0 {
                Text("\(late) min kortare, du kom sent").font(.caption2).foregroundStyle(.red)
                    .lineLimit(1).minimumScaleFactor(0.8)
            }
            Spacer(minLength: 2)
            nextTrain
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private var nextTrain: some View {
        let s = leg?.status
        let boarding = leg.map(BreakLogic.boarding)
        return VStack(alignment: .leading, spacing: 1) {
            HStack(spacing: 5) {
                Text(rest.nextTrain).font(.footnote.weight(.bold).monospacedDigit()).foregroundStyle(.black)
                    .padding(.horizontal, 7).padding(.vertical, 1)
                    .background(Capsule().fill(.orange))
                if let s {
                    if s.state == .canceled {
                        Text("Inställt").font(.caption.weight(.semibold)).foregroundStyle(.red)
                    } else {
                        Text(Display.delayText(s.delayMinutes)).font(.caption.weight(.semibold))
                            .foregroundStyle(s.delayMinutes > 0 ? .red : .green)
                    }
                }
                Spacer(minLength: 2)
                Text(Display.time(boarding?.time ?? rest.nextDep)).font(.footnote.weight(.semibold).monospacedDigit())
            }
            .lineLimit(1).minimumScaleFactor(0.7)
            if let s, s.state != .canceled {
                HStack(spacing: 4) {
                    Text(Display.headline(s)).lineLimit(1).minimumScaleFactor(0.7)
                    Spacer(minLength: 2)
                    if let track = boarding?.track { Text("Spår \(track)").fontWeight(.semibold).fixedSize() }
                }
                .font(.caption2).foregroundStyle(.secondary)
            }
            if let order = leg?.carOrder, s?.state != .canceled {
                CarOrderStrip(order: order, height: 16).padding(.top, 2)
            }
        }
        .padding(.horizontal, 10).padding(.vertical, 6)
        .background(.quaternary, in: RoundedRectangle(cornerRadius: 12))
    }
}

/// Stor nedräkning som går av sig själv, också med skärmen nere
struct BigTimer: View {
    var target: Date
    var up = false       // räknar uppåt från target, med plus framför
    var size: CGFloat = 44
    var weight: Font.Weight = .bold
    var design: Font.Design = .rounded

    var body: some View {
        Group {
            if up {
                HStack(spacing: 0) {
                    Text("+")
                    Text(timerInterval: target...target.addingTimeInterval(24 * 3600), countsDown: false)
                }
            } else {
                Text(timerInterval: target.addingTimeInterval(-24 * 3600)...target, countsDown: true)
            }
        }
        .font(.system(size: size, weight: weight, design: design)).monospacedDigit()
        .lineLimit(1).minimumScaleFactor(0.5)
    }
}
