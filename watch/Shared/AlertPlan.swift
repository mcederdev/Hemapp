import Foundation

// Vilka påminnelser som ska finnas: 6 minuter före varje kommande ankomst. Tiden är serverns beräknade ankomst,
// annars Trafikverkets tid eller tidtabellen flyttad med tågets aktuella försening (minus om det ligger före).
// Servern skickar också push, men Apples leverans kan dröja flera minuter på tåget. Bara en av dem ansvarar för ett
// uppehåll: klockan lägger notisen om appen nyss har hämtat tåget och säger till servern, som då är tyst.
// Ren logik utan notiser, så att den går att testa. Läggs om efter varje hämtning, så att tiderna följer förseningen.
struct PlannedAlert: Equatable {
    var id: String
    var fireAt: Date
    var title: String
    var body: String
    var eta: Date? = nil
    var name: String? = nil
}

/// En notis som klockan har lagt för ett uppehåll i stället för servern
struct ArmedAlert: Codable, Equatable {
    var fireAt: Date
    var eta: Date
}

enum AlertPlan {
    static let lead: TimeInterval = 5 * 60
    /// Uppehåll: helst 6 min före, så att det blir minst 5 även om tåget kör in lite tid
    static let stopLead: TimeInterval = 6 * 60
    /// Klockan tar bara uppehåll nära hämtningen, annars kan tåget ha hunnit bli försenat utan att klockan vet
    static let window: TimeInterval = 15 * 60
    /// Servern skickar från 6,5 min före. Klockan tar inte ett uppehåll så nära att servern kan ha hunnit skicka.
    static let margin: TimeInterval = 60
    /// Upprepas som serverns notis tills jag trycker OK
    static let repeats = [60.0, 120.0]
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

    static func title(_ name: String, _ eta: Date, at fire: Date) -> String {
        "\(name) om \(max(1, Int((eta.timeIntervalSince(fire) / 60).rounded()))) min"
    }

    /// Det klockan ansvarar för efter en omläggning: nya och flyttade notiser, och de som redan har gått (ett dygn)
    static func nowArmed(_ old: [String: ArmedAlert], scheduled: [PlannedAlert], now: Date = .now) -> [String: ArmedAlert] {
        var out = old.filter { $0.value.fireAt <= now && $0.value.fireAt > now.addingTimeInterval(-86_400) }
        for a in scheduled { if let eta = a.eta, a.id.hasPrefix("stop|") { out[a.id] = ArmedAlert(fireAt: a.fireAt, eta: eta) } }
        return out
    }

    /// until: signaturen där min del av tåget slutar. Uppehåll efter den får ingen påminnelse.
    /// shared: servern skickar också push, så uppehållen delas med den. acked: notiser jag redan har tryckt OK på.
    /// armed: notiser som klockan redan har lagt.
    static func plan(_ s: TrainStatus?, until endSig: String? = nil, shared: Bool = false, acked: Set<String> = [], armed: [String: ArmedAlert] = [:], now: Date = .now) -> [PlannedAlert] {
        guard let s, s.state == .running || s.state == .atStation || s.state == .notDeparted else { return [] }
        var out: [PlannedAlert] = []
        for stop in s.stops ?? [] {
            if let arr = stop.arrival, arr.actual == nil, !(arr.canceled ?? false), !stop.isCanceled,
               let time = stop.reminder?.eta ?? arr.estimated ?? arr.planned.map({ $0.addingTimeInterval(TimeInterval(s.delayMinutes * 60)) }) {
                var fire = time.addingTimeInterval(-stopLead)
                let id = stop.reminder?.key ?? "local|\(s.train)|\(s.date)|\(stop.signature)"
                let last = shared ? (s.fetchedAt ?? now).addingTimeInterval(window) : now.addingTimeInterval(12 * 3600)
                var allowed = !acked.contains(id)
                if shared {
                    if stop.reminder == nil { allowed = false }   // servern har redan skickat den
                    else if let mine = armed[id] {
                        allowed = allowed && mine.fireAt > now   // har den gått kommer den inte igen
                        fire = max(fire, now.addingTimeInterval(1))
                    } else { allowed = allowed && fire >= now.addingTimeInterval(margin) }
                }
                if allowed, fire > now, fire < last {
                    // Bara påstigning: ankomsten är ungefärlig, så avgången står i texten
                    var body = "Ankomst \(Display.time(time))"
                    if stop.exchange == "boarding", let dep = stop.departure?.planned { body = "Avgång \(Display.time(dep))" }
                    if let track = stop.track { body += stop.isTrackChanged ? " · nytt spår \(track)" : " · spår \(track)" }
                    if let x = stop.exchangeText { body += " · \(x.lowercased())" }
                    if stop.isShortPlatform, let p = stop.platform { body += " · kort plattform \(p.length) m" }
                    out.append(PlannedAlert(id: id, fireAt: fire,
                                            title: title(stop.name, time, at: fire), body: body, eta: time, name: stop.name))
                }
            }
            if let endSig, stop.signature == endSig { break }
            if out.count >= maxCount { break }
        }
        return out
    }
}
