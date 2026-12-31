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

    /// Uppläst text: "Vagnsordning, främst vagn 7, sedan 6, 5, 4, 3, 1"
    static func spoken(_ order: String?) -> String {
        let c = cars(order)
        guard let first = c.first else { return "" }
        let name = { (x: String) in Int(x) != nil ? "vagn \(x)" : x.lowercased() }
        return "Vagnsordning, främst \(name(first))" + (c.count > 1 ? ", sedan " + c.dropFirst().joined(separator: ", ") : "")
    }
}
