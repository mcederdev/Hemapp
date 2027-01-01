import Foundation

// Urtavlor: samma uppgifter, tre utseenden. Väljs på layoutsidan (svep åt höger från huvudsidan).
// Ordinarie är dagens design. Instrument (A) och Avskalad (B) kommer från skisserna 30 december 2026.

enum WatchFace: String, CaseIterable, Identifiable, Sendable {
    case standard, instrument, minimal

    var id: String { rawValue }
    var label: String {
        switch self {
        case .standard: return "Ordinarie"
        case .instrument: return "Instrument"
        case .minimal: return "Avskalad"
        }
    }
    var note: String {
        switch self {
        case .standard: return "Allt på kortet, som förut"
        case .instrument: return "Mätare, allt har en fast plats"
        case .minimal: return "En stor siffra, resten när det behövs"
        }
    }
}

enum FaceLogic {
    /// Det som en urtavla räknar mot under resan: nästa ankomst, eller avgången när tåget står still
    struct Target: Equatable {
        var stop: Stop
        var time: Date          // beräknad tid, annars tidtabell plus försening
        var planned: Date?
        var isDeparture: Bool
    }

    static func target(_ s: TrainStatus) -> Target? {
        guard let p = Display.primary(s) else { return nil }
        let departure = s.state == .notDeparted || (s.state == .atStation && s.here != nil)
        let t = departure ? p.stop.departure ?? p.time : p.time
        guard let planned = t?.planned ?? t?.estimated else { return nil }
        let delay = TimeInterval(max(0, s.delayMinutes) * 60)
        let best = t?.actual ?? t?.estimated ?? planned.addingTimeInterval(departure ? 0 : delay)
        return Target(stop: p.stop, time: best, planned: t?.planned, isDeparture: departure)
    }

    /// Hela minuter kvar, avrundat uppåt (12 min och 10 s visas som 13), aldrig under noll
    static func minutesLeft(to date: Date, now: Date) -> Int {
        max(0, Int((date.timeIntervalSince(now) / 60).rounded(.up)))
    }

    /// Den stora siffran: minuter, eller timmar och minuter från 100 min
    static func bigNumber(_ minutes: Int) -> String {
        minutes < 100 ? "\(minutes)" : "\(minutes / 60):\(String(format: "%02d", minutes % 60))"
    }

    /// Teckenstorlek för den stora siffran, så att siffrorna fyller ytan. Siffror är cirka 0,7 av
    /// teckenstorleken höga och 0,65 breda, kolonet cirka 0,3 brett.
    static func digitSize(_ text: String, in size: CGSize) -> CGFloat {
        let width = text.reduce(CGFloat(0)) { $0 + ($1 == ":" ? 0.3 : 0.65) }
        guard width > 0 else { return 10 }
        return max(10, min(size.height / 0.74, size.width / width))
    }

    /// Mätaren är en timme: så många streck tänds (1–60)
    static func litTicks(_ minutes: Int) -> Int { min(60, max(0, minutes)) }

    /// Ringens radie: så stor som möjligt, överst i ytan, utan att röra texterna i de nedre hörnen.
    /// corner är hörntextens storlek inklusive avståndet till kanten.
    static func dialRadius(in size: CGSize, corner: CGSize = .zero, gap: CGFloat = 4) -> CGFloat {
        var r = min(size.width / 2 - 4, size.height / 2)
        if corner.width > 0, corner.height > 0 {
            // Avståndet från ringens mitt till textens närmaste hörn ska vara minst r + gap
            let a = size.width / 2 - corner.width, b = size.height - corner.height
            if a > 0, b > 0 { r = min(r, (a * a + b * b - gap * gap) / (2 * (b + gap))) }
        }
        return max(0, r)
    }

    /// Dörrsidan utskriven, för den avskalade urtavlan
    static func sideWord(_ side: String?) -> String? {
        switch side {
        case "H": return "Höger"
        case "V": return "Vänster"
        case "B": return "Båda sidor"
        default: return nil
        }
    }

    /// Den korta förseningstexten i mätaren: "+4", "−2" eller nil när tåget är i tid
    static func delayShort(_ minutes: Int) -> String? {
        if minutes >= 1 { return "+\(minutes)" }
        if minutes <= -1 { return "−\(-minutes)" }
        return nil
    }
}
