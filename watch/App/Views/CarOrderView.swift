import SwiftUI

// Vagnsordningen som "1 → 7": bakersta vagnen till vänster, pilen pekar mot den främsta (Magnus 2027-01-01).
// Samma rad i alla tre urtavlorna: på sidan före första tåget och i rastvyn, och alltid i turens lista på Annat tåg.
struct CarOrderStrip: View {
    var order: String
    var height: CGFloat = 20      // textens ungefärliga höjd
    var label = true              // "Vagnar" före, när det får plats

    var body: some View {
        if let arrow = CarOrder.arrow(order) {
            HStack(spacing: 4) {
                if label { Text("Vagnar").font(.system(size: height * 0.6, weight: .semibold)).foregroundStyle(.secondary) }
                Text(arrow)
                    .font(.system(size: height * 0.85, weight: .bold, design: .rounded)).monospacedDigit()
                    .foregroundStyle(.orange)
            }
            .lineLimit(1).minimumScaleFactor(0.6)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(CarOrder.spoken(order))
        }
    }
}

/// Egen sida under första tågets kort, bara innan tåget har gått: tåget, var jag kliver på och vagnsordningen stort
struct CarOrderPage: View {
    @Environment(AppModel.self) private var model
    var leg: Leg

    var body: some View {
        let boarding = CarOrder.boarding(leg)
        let minimal = model.face == .minimal
        VStack(alignment: .leading, spacing: 6) {
            Text("Vagnsordning")
                .font(minimal ? .title3.weight(.light) : .headline.weight(.bold))
                .foregroundStyle(model.face == .instrument ? .orange : .primary)
            Text("\(leg.train) mot \(leg.status?.destination ?? leg.toName ?? "")")
                .font(.footnote.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7)
            Spacer(minLength: 0)
            CarOrderStrip(order: leg.carOrder ?? "", height: 44, label: false)
                .frame(maxWidth: .infinity)
            Text("Pilen pekar mot främsta vagnen").font(.caption2).foregroundStyle(.secondary)
                .lineLimit(2).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            HStack {
                Text("\(boarding.name ?? "") \(Display.time(boarding.time))").lineLimit(1).minimumScaleFactor(0.7)
                Spacer(minLength: 2)
                if let track = boarding.track { Text("Spår \(track)").fontWeight(.semibold).fixedSize() }
            }
            .font(.footnote.monospacedDigit())
            .padding(.horizontal, 8)
            .padding(.bottom, 4)
        }
        .padding(.horizontal, 4)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}
