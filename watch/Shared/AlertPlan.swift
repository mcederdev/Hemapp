import Foundation

// Vilka påminnelser som ska finnas: 5 minuter före varje kommande ankomst. Tiden är Trafikverkets beräknade tid,
// annars tidtabellen flyttad med tågets aktuella försening (minus om det ligger före).
// Ren logik utan notiser, så att den går att testa. Läggs om efter varje hämtning, så att tiderna följer förseningen.
struct PlannedAlert: Equatable {
    var id: String
    var fireAt: Date
    var title: String
    var body: String
}

enum AlertPlan {
    static let lead: TimeInterval = 5 * 60
    static let maxCount = 20
    static let breakPrefix = "local|rast|"

    /// "Gå om 5 min" före varje rast tar slut
    static func breaks(_ tour: Tour?, now: Date = .now) -> [PlannedAlert] {
        (tour?.breaks ?? []).compactMap { b in
            let fire = b.leaveAt.addingTimeInterval(-lead)
            guard fire > now else { return nil }
            let boarding = tour?.trains.first { $0.id == b.next }.map(BreakLogic.boarding)
            var body = "Tåg \(b.nextTrain) går \(Display.time(boarding?.time ?? b.nextDep))"
            if let track = boarding?.track { body += " · spår \(track)" }
            return PlannedAlert(id: breakPrefix + b.id, fireAt: fire, title: "Gå om 5 min", body: body)
        }
    }

    /// until: signaturen där min del av tåget slutar. Uppehåll efter den får ingen påminnelse.
    static func plan(_ s: TrainStatus?, until endSig: String? = nil, now: Date = .now) -> [PlannedAlert] {
        guard let s, s.state == .running || s.state == .atStation || s.state == .notDeparted else { return [] }
        var out: [PlannedAlert] = []
        for stop in s.stops ?? [] {
            if let arr = stop.arrival, arr.actual == nil, !(arr.canceled ?? false), !stop.isCanceled,
               let time = arr.estimated ?? arr.planned.map({ $0.addingTimeInterval(TimeInterval(s.delayMinutes * 60)) }) {
                let fire = time.addingTimeInterval(-lead)
                if fire > now.addingTimeInterval(5), fire < now.addingTimeInterval(12 * 3600) {
                    // Bara påstigning: ankomsten är ungefärlig, så avgången står i texten
                    var body = "Ankomst \(Display.time(time))"
                    if stop.exchange == "boarding", let dep = stop.departure?.planned { body = "Avgång \(Display.time(dep))" }
                    if let track = stop.track { body += stop.isTrackChanged ? " · nytt spår \(track)" : " · spår \(track)" }
                    if let x = stop.exchangeText { body += " · \(x.lowercased())" }
                    out.append(PlannedAlert(id: "local|\(s.train)|\(s.date)|\(stop.signature)", fireAt: fire,
                                            title: "\(stop.name) om 5 min", body: body))
                }
            }
            if let endSig, stop.signature == endSig { break }
            if out.count >= maxCount { break }
        }
        return out
    }
}
