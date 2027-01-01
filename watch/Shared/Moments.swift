import Foundation

// Vad klockan ska visa just nu i stället för det vanliga kortet: rasten eller stationen.
// Rena funktioner av tiden och senaste svaret, så att de går att testa (Tests/).

enum BreakLogic {
    /// Så här långt före blir det "Dags att gå"
    static let soon: TimeInterval = 5 * 60

    /// Rasten som pågår, från min ankomst tills jag måste gå
    static func current(_ breaks: [Break]?, now: Date = .now) -> Break? {
        breaks?.first { ($0.showFrom ?? $0.start) <= now && now < $0.leaveAt }
    }

    /// Det korta ordet på klockans rad
    static func label(_ b: Break, now: Date = .now) -> String {
        isSoon(b, now: now) ? "Dags att gå" : (b.kind == "disp" ? "Disp" : "Rast")
    }

    static func isSoon(_ b: Break, now: Date = .now) -> Bool { b.leaveAt.timeIntervalSince(now) <= soon }

    /// Tåget i turen vars kort visar rasten: nästa tåg, eller det pågående när nästa tåg inte finns i listan (8xxxx)
    static func host(_ b: Break, in tour: Tour) -> String? {
        if tour.trains.contains(where: { $0.id == b.next }) { return b.next }
        guard let i = tour.current, tour.trains.indices.contains(i) else { return tour.trains.last?.id }
        return tour.trains[i].id
    }

    /// Nästa tågs avgång där jag kliver på: beräknad tid, annars tidtabellen plus förseningen
    static func boarding(_ leg: Leg) -> (time: Date?, track: String?) {
        let all = (leg.status?.passedStops ?? []) + (leg.status?.stops ?? [])
        guard let stop = all.first(where: { $0.signature == leg.fromSig }) else { return (leg.dep, nil) }
        let delay = TimeInterval(max(0, leg.status?.delayMinutes ?? 0) * 60)
        return (stop.departure?.estimated ?? stop.departure?.planned?.addingTimeInterval(delay) ?? leg.dep, stop.track)
    }
}

struct StationMoment: Equatable {
    enum Phase: Equatable {
        case arriving    // på väg in, räknar ner till ankomst
        case due         // borde vara framme, men ankomsten är inte rapporterad än
        case departing   // vid plattformen, räknar ner till annonserad avgång
        case final       // sista 30 sekunderna
        case now         // avgångstiden har precis passerat
        case overdue     // mer än en minut efter avgångstid, räknar uppåt
    }
    var phase: Phase
    var stop: Stop
    var target: Date             // tiden som räknas mot
    var dwellMinutes: Int?       // planerat uppehåll
    var technical: Date?         // teknisk avgångstid, om den är senare
    var nextName: String?
    /// Avgången som visas på väg in: aldrig före den beräknade ankomsten
    var shownDeparture: Date? {
        guard let t = stop.departure?.estimated ?? stop.departure?.planned else { return nil }
        return max(t, target)
    }
    var nextTime: Date?
}

enum StationLogic {
    /// Stationsvyn börjar när notisen kommer, 5 min före (servern skickar från 5 min 30 s)
    static let lead: TimeInterval = 5 * 60 + 30
    static let finalSeconds: TimeInterval = 30
    /// Avgången rapporteras med fördröjning. Först efter så här lång tid räknas den som sen.
    static let grace: TimeInterval = 60

    static func moment(_ s: TrainStatus?, from startSig: String? = nil, until endSig: String? = nil, now: Date = .now) -> StationMoment? {
        guard let s else { return nil }
        let stop: Stop?
        switch s.state {
        case .running, .notDeparted: stop = s.next
        case .atStation: stop = s.here
        default: return nil
        }
        guard let stop, !stop.isCanceled, isMine(stop, s, from: startSig, until: endSig) else { return nil }
        let after = nextStop(after: stop, s, until: endSig)
        let isEnd = stop.signature == endSig
        let dep = isEnd ? nil : stop.departure
        var dwell: Int?
        if let a = stop.arrival?.planned, let d = dep?.planned { dwell = Int(d.timeIntervalSince(a) / 60) }

        func make(_ phase: StationMoment.Phase, _ target: Date) -> StationMoment {
            let technical = dep?.technical.flatMap { t in dep?.planned.map { t.timeIntervalSince($0) >= 30 } == true ? t : nil }
            return StationMoment(phase: phase, stop: stop, target: target, dwellMinutes: dwell, technical: technical,
                                 nextName: after?.name, nextTime: after?.time)
        }

        if s.state == .running {
            guard let eta = stop.arrival?.estimated ?? stop.arrival?.planned?.addingTimeInterval(TimeInterval(s.delayMinutes * 60)) else { return nil }
            let left = eta.timeIntervalSince(now)
            if left > lead || left < -5 * 60 { return nil }
            return make(left > 0 ? .arriving : .due, eta)
        }
        // Räknar mot den annonserade avgångstiden (Magnus)
        guard let dep, dep.actual == nil, !(dep.canceled ?? false), let planned = dep.planned else { return nil }
        let left = planned.timeIntervalSince(now)
        if s.state == .notDeparted, left > lead { return nil }
        if left > finalSeconds { return make(.departing, planned) }
        if left > 0 { return make(.final, planned) }
        return make(left > -grace ? .now : .overdue, planned)
    }

    /// Bara uppehåll på min del av tåget. Innan jag har klivit på kör någon annan.
    private static func isMine(_ stop: Stop, _ s: TrainStatus, from startSig: String?, until endSig: String?) -> Bool {
        let all = ((s.passedStops ?? []) + (s.stops ?? [])).map(\.signature)
        guard let i = all.firstIndex(of: stop.signature) else { return true }
        if let startSig, let f = all.firstIndex(of: startSig), i < f { return false }
        if let endSig, let e = all.lastIndex(of: endSig), i > e { return false }
        return true
    }

    private static func nextStop(after stop: Stop, _ s: TrainStatus, until endSig: String?) -> (name: String, time: Date?)? {
        if stop.signature == endSig { return nil }
        let stops = s.stops ?? []
        let rest = stops.firstIndex { $0.signature == stop.signature }.map { stops[($0 + 1)...] } ?? stops[...]
        guard let n = rest.first(where: { !$0.isCanceled && $0.arrival != nil }) else { return nil }
        let delay = TimeInterval(max(0, s.delayMinutes) * 60)
        return (n.name, n.arrival?.estimated ?? n.arrival?.planned?.addingTimeInterval(delay))
    }
}
