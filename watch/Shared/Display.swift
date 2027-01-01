import Foundation

// Texter och tidslogik för det som visas. Allt här är rena funktioner, så att de går att testa (Tests/).

enum Freshness {
    /// Efter så här lång tid markeras uppgifterna som gamla
    static let staleAfter: TimeInterval = 120

    static func isStale(_ fetched: Date?, now: Date = .now) -> Bool {
        guard let fetched else { return true }
        return now.timeIntervalSince(fetched) > staleAfter
    }

    /// "nyss", "för 40 s sedan", "för 3 min sedan", "för 2 h sedan"
    static func ageText(_ fetched: Date?, now: Date = .now) -> String {
        guard let fetched else { return "aldrig hämtat" }
        let s = max(0, Int(now.timeIntervalSince(fetched)))
        if s < 10 { return "nyss" }
        if s < 60 { return "för \(s) s sedan" }
        if s < 3600 { return "för \(s / 60) min sedan" }
        return "för \(s / 3600) h sedan"
    }
}

enum DelayLevel { case onTime, late, veryLate, early }

enum Display {
    static func delayText(_ minutes: Int) -> String {
        if minutes >= 1 { return "+\(minutes) min" }
        if minutes <= -1 { return "\(-minutes) min före" }
        return "I tid"
    }

    static func delayLevel(_ minutes: Int) -> DelayLevel {
        if minutes >= 6 { return .veryLate }
        if minutes >= 1 { return .late }   // redan 1 min sent räknas (Magnus)
        if minutes <= -1 { return .early }
        return .onTime
    }

    static func time(_ date: Date?) -> String {
        guard let date else { return "–" }
        return date.formatted(.dateTime.hour(.twoDigits(amPM: .omitted)).minute(.twoDigits))
    }

    /// Klockslag i dag, annars datum och klockslag
    static func dayTime(_ date: Date, now: Date = .now) -> String {
        if Calendar.current.isDate(date, inSameDayAs: now) { return time(date) }
        return "\(date.formatted(.dateTime.day().month(.abbreviated))) \(time(date))"
    }

    static func timeWithSeconds(_ date: Date?) -> String {
        guard let date else { return "–" }
        return date.formatted(.dateTime.hour(.twoDigits(amPM: .omitted)).minute(.twoDigits).second(.twoDigits))
    }

    /// Var tåget är, på en rad
    static func headline(_ s: TrainStatus) -> String {
        let name = s.place?.name ?? ""
        switch s.state {
        case .notDeparted: return name.isEmpty ? "Har inte avgått" : "Avgår från \(name)"
        case .atStation: return "Står i \(name)"
        case .running:
            if s.beyondData == true { return "Lämnade \(name), utanför Sverige" }
            if s.place?.kind == "passed" { return "Passerade \(name) \(time(s.place?.at))" }
            if s.place?.kind == "near" { return "Vid \(name)" }
            return name.isEmpty ? "Kör" : "Lämnade \(name)"
        case .arrived:
            if s.beyondData == true { return "Lämnade \(name), utanför Sverige" }
            return name.isEmpty ? "Framme" : "Framme i \(name)"
        case .canceled: return "Inställt"
        case .unknown: return "Okänt läge"
        }
    }

    struct Primary: Equatable {
        var title: String
        var stop: Stop
        var time: StopTime?
    }

    /// Det viktigaste uppehållet just nu: avgången om tåget inte har gått eller står still, annars nästa ankomst
    static func primary(_ s: TrainStatus) -> Primary? {
        switch s.state {
        case .notDeparted:
            guard let stop = s.next else { return nil }
            return Primary(title: "Avgår", stop: stop, time: stop.departure ?? stop.arrival)
        case .atStation:
            if let here = s.here { return Primary(title: "Avgår härifrån", stop: here, time: here.departure) }
            guard let stop = s.next else { return nil }
            return Primary(title: "Nästa", stop: stop, time: stop.shownTime)
        case .running:
            guard let stop = s.next else { return nil }
            return Primary(title: "Nästa", stop: stop, time: stop.shownTime)
        case .arrived, .canceled, .unknown:
            return nil
        }
    }

    /// Följt tåg: ankomsten till slutstationen. Trafikverkets prognos om den finns,
    /// annars tidtabellen plus tågets försening just nu. Nil om slutstationen redan står i rutan.
    struct FinalArrival: Equatable {
        var stop: Stop
        var eta: Date
        var delay: Int      // minuter mot tidtabellen
    }

    static func finalArrival(_ s: TrainStatus) -> FinalArrival? {
        guard let last = (s.stops ?? []).last(where: { !$0.isCanceled && $0.arrival?.planned != nil }),
              last.signature != primary(s)?.stop.signature,
              let planned = last.arrival?.planned else { return nil }
        let eta = last.arrival?.estimated ?? planned.addingTimeInterval(Double(max(0, s.delayMinutes)) * 60)
        return FinalArrival(stop: last, eta: eta, delay: Int((eta.timeIntervalSince(planned) / 60).rounded()))
    }

    /// Nedräkning till avgång när tåget står vid en station med resandeutbyte och inte är sent.
    /// Räknar mot den annonserade tiden. Den tekniska visas bara om den är senare.
    struct Countdown: Equatable {
        var advertised: Date
        var technical: Date?
    }

    static func countdown(_ s: TrainStatus, now: Date = Date()) -> Countdown? {
        let dep: StopTime?
        switch s.state {
        case .atStation: dep = s.here?.departure
        case .notDeparted: dep = s.next?.departure   // står på första stationen
        default: return nil
        }
        guard let dep, dep.actual == nil, !(dep.canceled ?? false), let advertised = dep.planned else { return nil }
        if let est = dep.estimated, est.timeIntervalSince(advertised) >= 60 { return nil }   // sent: ingen nedräkning
        if s.delayMinutes > 0 { return nil }
        let left = advertised.timeIntervalSince(now)
        // Visas från 20 min före till avgångstiden. Vid första stationen står tåget ofta länge, därför gränsen.
        guard left > -60, left <= 20 * 60 else { return nil }
        let technical = dep.technical.flatMap { $0.timeIntervalSince(advertised) >= 30 ? $0 : nil }
        return Countdown(advertised: advertised, technical: technical)
    }

    /// Är tiden sen (minst 1 min efter tidtabellen)?
    /// "1 h 56 min" eller "23 min"
    static func remaining(to date: Date, now: Date = .now) -> String {
        let m = max(0, Int(date.timeIntervalSince(now) / 60))
        return m >= 60 ? "\(m / 60) h \(m % 60) min" : "\(m) min"
    }

    static func isLate(_ t: StopTime?) -> Bool {
        guard let planned = t?.planned, let best = t?.estimated ?? t?.actual else { return false }
        return best.timeIntervalSince(planned) >= 60
    }

    /// Tågets nummer och slutstation, t.ex. "538 → Stockholm C"
    static func title(train: String, destination: String?) -> String {
        guard let destination, !destination.isEmpty else { return train }
        return "\(train) → \(destination)"
    }

    /// Störningen som visas på kortet: den större, annars den närmaste. Servern har redan sorterat.
    static func warning(_ s: TrainStatus) -> Disruption? { s.disruptions?.first }

    static func speed(_ s: TrainStatus) -> String? {
        guard let v = s.speed, s.state == .running else { return nil }
        return "\(v) km/h"
    }

    /// Varningen för kort plattform vid nästa uppehåll, på farthens plats: "Kort 177 m". Bara på väg dit.
    static func platformWarning(_ s: TrainStatus) -> String? {
        guard s.state == .running else { return nil }
        return s.next?.shortPlatformCompact
    }

    /// Farten och varningen delar plats och turas om (var tredje sekund). Utan fart syns bara varningen,
    /// och med handleden nere (ingen animering) står varningen kvar, för den är viktigast.
    static func speedSlot(speed: String?, warning: String?, tick: Int, still: Bool = false) -> (text: String, isWarning: Bool)? {
        guard let warning else { return speed.map { ($0, false) } }
        guard let speed, !still else { return (warning, true) }
        return tick % 2 == 0 ? (speed, false) : (warning, true)
    }
}
