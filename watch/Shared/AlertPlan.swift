import Foundation

// Vilka påminnelser som ska finnas: drygt 5 minuter före varje kommande ankomst. Tiden är serverns beräknade ankomst,
// annars Trafikverkets tid eller tidtabellen flyttad med tågets aktuella försening (minus om det ligger före).
// Skickar servern push är klockans påminnelse en reserv, för Apples leverans kan dröja flera minuter på tåget. Den har
// samma id som pushen, så att den ena ersätter den andra på klockan.
// Ren logik utan notiser, så att den går att testa. Läggs om efter varje hämtning, så att tiderna följer förseningen.
struct PlannedAlert: Equatable {
    var id: String
    var fireAt: Date
    var title: String
    var body: String
}

enum AlertPlan {
    static let lead: TimeInterval = 5 * 60
    /// Uppehåll: aldrig mindre än 5 min före. Serverns push går 5,5–6,5 min före, så reserven kommer efter den.
    static let stopLead: TimeInterval = 5 * 60 + 15
    /// Reserven läggs bara när den ligger nära hämtningen, annars kan tåget ha hunnit bli försenat utan att klockan vet
    static let backupWindow: TimeInterval = 15 * 60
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
    /// backup: servern skickar också push. acked: notiser jag redan har tryckt OK på.
    static func plan(_ s: TrainStatus?, until endSig: String? = nil, backup: Bool = false, acked: Set<String> = [], now: Date = .now) -> [PlannedAlert] {
        guard let s, s.state == .running || s.state == .atStation || s.state == .notDeparted else { return [] }
        var out: [PlannedAlert] = []
        for stop in s.stops ?? [] {
            if let arr = stop.arrival, arr.actual == nil, !(arr.canceled ?? false), !stop.isCanceled,
               let time = stop.reminder?.eta ?? arr.estimated ?? arr.planned.map({ $0.addingTimeInterval(TimeInterval(s.delayMinutes * 60)) }) {
                let fire = time.addingTimeInterval(-stopLead)
                let id = stop.reminder?.key ?? "local|\(s.train)|\(s.date)|\(stop.signature)"
                let last = backup ? (s.fetchedAt ?? now).addingTimeInterval(backupWindow) : now.addingTimeInterval(12 * 3600)
                if fire > now, fire < last, !acked.contains(id), !backup || stop.reminder != nil {
                    // Bara påstigning: ankomsten är ungefärlig, så avgången står i texten
                    var body = "Ankomst \(Display.time(time))"
                    if stop.exchange == "boarding", let dep = stop.departure?.planned { body = "Avgång \(Display.time(dep))" }
                    if let track = stop.track { body += stop.isTrackChanged ? " · nytt spår \(track)" : " · spår \(track)" }
                    if let x = stop.exchangeText { body += " · \(x.lowercased())" }
                    out.append(PlannedAlert(id: id, fireAt: fire,
                                            title: "\(stop.name) om 5 min", body: body))
                }
            }
            if let endSig, stop.signature == endSig { break }
            if out.count >= maxCount { break }
        }
        return out
    }
}
