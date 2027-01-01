import Foundation

// Vagnsordningen från Trafikverket där jag kliver på, främsta vagnen först ("7-6-5-4-3-1", "Lok-9-8-7").
// Visas bara på sidan före turens första tåg och i rastvyn (Magnus 2026-12-31), aldrig under resan.
enum CarOrder {
    /// Vagnarna i ordning, främsta först. Tom när uppgiften saknas.
    static func cars(_ order: String?) -> [String] {
        (order ?? "").split(separator: "-").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
    }

    /// Sidan med vagnsordningen under första tågets kort: bara innan det tåget har gått
    static func showsFirstPage(_ leg: Leg, index: Int) -> Bool {
        guard index == 0, leg.done != true, !cars(leg.carOrder).isEmpty else { return false }
        return leg.status?.state == .notDeparted
    }

    /// Som Magnus vill läsa den: bakersta vagnen → främsta, t.ex. "1 → 7" när 7 går först.
    /// Lok och andra icke-nummer räknas inte. Nil när inga vagnnummer finns.
    static func arrow(_ order: String?) -> String? {
        let numbers = cars(order).filter { Int($0) != nil }
        guard let front = numbers.first, let rear = numbers.last else { return nil }
        return front == rear ? front : "\(rear) → \(front)"
    }

    /// Tåglängden som Magnus vill ha den i rutan: "164m"
    static func lengthText(_ meters: Int?) -> String? {
        guard let meters, meters > 0 else { return nil }
        return "\(meters)m"
    }

    /// Uppläst text: "Vagnsordning, vagn 7 först, vagn 1 sist"
    static func spoken(_ order: String?) -> String {
        let numbers = cars(order).filter { Int($0) != nil }
        guard let front = numbers.first, let rear = numbers.last else { return "" }
        return front == rear ? "Vagnsordning, vagn \(front)" : "Vagnsordning, vagn \(front) först, vagn \(rear) sist"
    }

    /// Där jag kliver på: stationen, avgångstiden och spåret. Utan matchande station: tågets nästa avgång.
    static func boarding(_ leg: Leg) -> (name: String?, time: Date?, track: String?) {
        let all = (leg.status?.passedStops ?? []) + (leg.status?.stops ?? [])
        let delay = TimeInterval(max(0, leg.status?.delayMinutes ?? 0) * 60)
        let stop = all.first { $0.signature == leg.fromSig } ?? (leg.status?.state == .notDeparted ? leg.status?.next : nil)
        guard let stop else { return (leg.fromName, leg.dep, nil) }
        let time = stop.departure?.estimated ?? stop.departure?.planned?.addingTimeInterval(delay) ?? leg.dep
        return (stop.name, time, stop.track)
    }
}
