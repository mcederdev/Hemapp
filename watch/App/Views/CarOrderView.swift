import SwiftUI

// Vagnsordningen som en rad rutor, främsta vagnen till vänster och tänd i orange.
// Samma rad i alla tre urtavlorna: på sidan före första tåget och i rastvyn.
struct CarOrderStrip: View {
    var order: String
    var height: CGFloat = 20
    var label = true          // "Främst" före rutorna, när det får plats

    var body: some View {
        let cars = CarOrder.cars(order)
        ViewThatFits(in: .horizontal) {
            if label { row(cars, label: true) }
            row(cars, label: false)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(CarOrder.spoken(order))
    }

    private func row(_ cars: [String], label: Bool) -> some View {
        HStack(spacing: 3) {
            if label {
                Text("Främst").font(.caption2.weight(.semibold)).foregroundStyle(.orange).fixedSize()
            }
            ForEach(Array(cars.enumerated()), id: \.offset) { i, car in
                Text(car)
                    .font(.system(size: height * 0.62, weight: .bold, design: .rounded)).monospacedDigit()
                    .lineLimit(1).minimumScaleFactor(0.5)
                    .frame(minWidth: height * 0.85, maxWidth: car.count > 2 ? nil : height * 1.1)
                    .frame(height: height)
                    .padding(.horizontal, car.count > 2 ? 3 : 0)
                    .foregroundStyle(i == 0 ? .black : .primary)
                    .background(RoundedRectangle(cornerRadius: height * 0.25)
                        .fill(i == 0 ? AnyShapeStyle(.orange) : AnyShapeStyle(.quaternary)))
            }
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
            CarOrderStrip(order: leg.carOrder ?? "", height: 30, label: false)
                .frame(maxWidth: .infinity)
            Text("Främsta vagnen först, i färdriktningen").font(.caption2).foregroundStyle(.secondary)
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
