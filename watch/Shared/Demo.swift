import Foundation

// Påhittade tåg för alla lägen, så att appen går att prova när inget tåg går.
// Tiderna räknas från nu, så demot ser levande ut när som helst på dygnet.

enum DemoScenario: String, CaseIterable, Identifiable, Sendable {
    case running, atStation, notDeparted, trackChange, canceled, rast, station, disruption, shortPlatform, noTour, done, offline, stale

    var id: String { rawValue }
    var label: String {
        switch self {
        case .running: return "Kör, försenat"
        case .atStation: return "Står vid station"
        case .notDeparted: return "Ej avgånget"
        case .trackChange: return "Nytt spår"
        case .canceled: return "Inställt"
        case .rast: return "Rast"
        case .station: return "Stationsvyn, spelas upp"
        case .disruption: return "Störning på vägen"
        case .shortPlatform: return "Kort plattform"
        case .noTour: return "Ingen tur i dag"
        case .done: return "Turen klar"
        case .offline: return "Inget nät"
        case .stale: return "Gamla uppgifter"
        }
    }
}

struct DemoSource: TrainSource {
    var scenario: DemoScenario
    var now: Date = .now
    var start: Date = .now   // när demot valdes

    func tour() async throws -> Tour {
        if scenario == .offline { throw FetchError.offline }
        switch scenario {
        case .rast: return Demo.restTour(start: start, now: now)
        case .station: return Demo.stationTour(start: start, now: now)
        default: return Demo.tour(scenario, now: now)
        }
    }

    func train(_ number: String) async throws -> TrainStatus {
        if scenario == .offline { throw FetchError.offline }
        if number == "0" { throw FetchError.notFound("Tåg 0 hittades inte i går eller i dag") }
        if scenario == .station, var s = Demo.stationTour(start: start, now: now).trains.first?.status {
            s.train = number   // följt tåg spelar upp samma stationsförlopp
            return s
        }
        var s = Demo.status(train: number, scenario: .running, now: now)
        s.destination = "Göteborg C"   // påhittat, samma för alla nummer i demoläget
        s.carOrder = "7-6-5-4-3-1"; s.length = 164
        return s
    }
}

enum Demo {
    static func t(_ now: Date, _ minutes: Double) -> Date { now.addingTimeInterval(minutes * 60) }

    static func stop(_ sig: String, _ name: String, arr: Date?, dep: Date?, est: Double = 0, track: String?, changed: Bool = false, canceled: Bool = false, actualArr: Bool = false) -> Stop {
        Stop(signature: sig, name: name,
             arrival: arr.map { StopTime(planned: $0, estimated: est != 0 ? $0.addingTimeInterval(est * 60) : nil, actual: actualArr ? $0.addingTimeInterval(est * 60) : nil, canceled: canceled) },
             departure: dep.map { StopTime(planned: $0, estimated: est != 0 ? $0.addingTimeInterval(est * 60) : nil, actual: nil, canceled: canceled) },
             track: track, trackChanged: changed, canceled: canceled, kind: nil)
    }

    /// Ett tåg Malmö C → Stockholm C i olika lägen
    static func status(train: String, scenario: DemoScenario, now: Date) -> TrainStatus {
        let fetched = scenario == .stale ? t(now, -4) : now
        var s = TrainStatus(train: train, date: String(ISO8601DateFormatter().string(from: now).prefix(10)), owner: "SJ",
                            origin: "Malmö C", destination: "Stockholm C", startsAt: t(now, -40), endsAt: t(now, 230),
                            state: .running, place: Place(kind: "passed", signature: "Mlb", name: "Mellby", at: t(now, -1)),
                            lastReport: Place(kind: "departure", signature: "Lu", name: "Lund C", at: t(now, -26)),
                            speed: 187, positionAt: t(now, -0.3), here: nil, next: nil, stops: [],
                            delayMinutes: 4, partlyCanceled: false, beyondData: false,
                            reasons: ["Fordonsfel"], possibleReasons: [PossibleReason(code: "ISA05", text: "Signalställverk, RBC eller linjeblockering", place: "Hm", at: t(now, -30))],
                            fetchedAt: fetched)
        var upcoming = [
            stop("Hm", "Hässleholm C", arr: t(now, 3), dep: t(now, 5), est: 4, track: "3"),
            stop("Av", "Alvesta", arr: t(now, 51), dep: t(now, 53), est: 4, track: "2"),
            stop("N", "Nässjö C", arr: t(now, 85), dep: t(now, 86), est: 3, track: "5"),
            stop("Lp", "Linköping C", arr: t(now, 139), dep: t(now, 141), est: 2, track: "1"),
            stop("Cst", "Stockholm C", arr: t(now, 230), dep: nil, track: "14")
        ]
        // Påhittade sidor
        for (i, side) in ["V", "V", "H", "H", "V"].enumerated() { upcoming[i].side = side }
        s.stops = upcoming
        s.next = upcoming[0]
        // Passerade: Malmö C och Lund C, med verklig tid
        func gone(_ sig: String, _ name: String, arr: Double?, dep: Double, late: Double, track: String) -> Stop {
            Stop(signature: sig, name: name,
                 arrival: arr.map { StopTime(planned: t(now, $0), estimated: nil, actual: t(now, $0 + late), canceled: false) },
                 departure: StopTime(planned: t(now, dep), estimated: nil, actual: t(now, dep + late), canceled: false),
                 track: track, trackChanged: false, canceled: false, kind: nil)
        }
        s.passedStops = [gone("M", "Malmö C", arr: nil, dep: -40, late: 1, track: "2b"), gone("Lu", "Lund C", arr: -30, dep: -28, late: 2, track: "1")]
        switch scenario {
        case .running, .stale, .offline, .noTour, .done, .rast, .station: break
        case .disruption:
            // Lund 8 min bort: kortet med störningen syns (inte stationsvyn), och Hässleholm (+3) tas bort så att ordningen stämmer
            s.next = stop("Lu", "Lund C", arr: t(now, 8), dep: t(now, 9), track: "1")
            s.next?.side = "H"
            s.next?.exchange = "boarding"
            s.stops = [s.next!] + upcoming.dropFirst(); s.passedStops = Array(s.passedStops?.prefix(1) ?? [])
            s.place = Place(kind: "left", signature: "M", name: "Malmö C", at: t(now, -2))
            s.reasons = []
            s.possibleReasons = [PossibleReason(code: "JDM01", text: "Fordonsfel", place: "M", at: t(now, -30), placeName: "Malmö C", own: true)]
            s.disruptions = [Disruption(id: "demo", major: true, title: "Signalfel i Alvesta", text: "Påhittat: tågen går i låg fart förbi Alvesta.", place: "Alvesta", eta: t(now, 55), until: t(now, 90))]
        case .shortPlatform:
            // Dubbelt X2 (329 m) mot Höör spår 3 (177 m), 12 min bort: farten och varningen turas om
            var hoor = stop("Hö", "Höör", arr: t(now, 12), dep: t(now, 13), track: "3")
            hoor.side = "H"
            hoor.platform = PlatformInfo(length: 177, train: 329, short: true)
            s.next = hoor
            s.stops = [hoor] + upcoming
            s.delayMinutes = 0; s.reasons = []; s.possibleReasons = []
        case .trackChange:
            s.next?.track = "4a"; s.next?.trackChanged = true
            s.stops?[0] = s.next!
        case .atStation:
            s.state = .atStation; s.speed = 0; s.delayMinutes = 1; s.reasons = []; s.possibleReasons = []
            s.place = Place(kind: "at", signature: "Lu", name: "Lund C", at: nil)
            s.passedStops = Array(s.passedStops?.prefix(1) ?? [])
            s.here = stop("Lu", "Lund C", arr: t(now, -1), dep: t(now, 1), est: 1, track: "1", actualArr: true)
        case .notDeparted:
            s.state = .notDeparted; s.speed = nil; s.delayMinutes = 0; s.reasons = []; s.possibleReasons = []; s.lastReport = nil
            s.place = Place(kind: "origin", signature: "M", name: "Malmö C", at: nil)
            s.next = stop("M", "Malmö C", arr: nil, dep: t(now, 12), track: "2b")
            s.stops = [s.next!] + upcoming; s.passedStops = []
        case .canceled:
            s.state = .canceled; s.speed = nil; s.delayMinutes = 0; s.next = nil; s.stops = []
            s.reasons = ["Inställt", "Personalbrist"]; s.possibleReasons = []; s.place = nil
        }
        return s
    }

    /// Kom 12 min sent till Linköping. Rasten slutar 6 min efter att demot valdes, så "Dags att gå" kommer efter en minut.
    static func restTour(start: Date, now: Date) -> Tour {
        var tour = Demo.tour(.running, now: now)
        let leave = t(start, 6)
        tour.trains[0].done = true
        var next = status(train: "529", scenario: .running, now: now)
        next.origin = "Stockholm C"; next.destination = "Malmö C"; next.delayMinutes = 0; next.reasons = []; next.possibleReasons = []
        next.place = Place(kind: "passed", signature: "Nr", name: "Norrköping C", at: t(now, -2))
        next.next = stop("Lp", "Linköping C", arr: t(start, 11), dep: t(start, 13), track: "4")
        next.stops = [next.next!, stop("M", "Malmö C", arr: t(start, 180), dep: nil, track: "2b")]
        next.passedStops = []
        tour.trains[1].status = next
        tour.trains[1].fromSig = "Lp"; tour.trains[1].toSig = "M"; tour.trains[1].dep = t(start, 13)
        tour.current = 1
        tour.breaks = [Break(kind: "rast", start: t(start, -47), leaveAt: leave, showFrom: t(start, -35), lateMinutes: 12,
                             next: tour.trains[1].id, nextTrain: "529", nextDep: t(start, 13))]
        return tour
    }

    /// Alla lägen på fyra minuter: ankomst efter 1 min, avgångstid efter 2 min, tåget går efter 3 min 30 s
    static func stationTour(start: Date, now: Date) -> Tour {
        var tour = Demo.tour(.running, now: now)
        var s = status(train: "526", scenario: .running, now: now)
        var hm = stop("Hm", "Hässleholm C", arr: t(start, 1), dep: t(start, 2), track: "3")
        hm.departure?.technical = t(start, 3); hm.side = "V"
        let av = stop("Av", "Alvesta", arr: t(start, 47), dep: t(start, 49), track: "2")
        s.delayMinutes = 0; s.reasons = []; s.possibleReasons = []
        s.next = hm; s.stops = [hm, av]
        let elapsed = now.timeIntervalSince(start)
        if elapsed >= 60 { hm.arrival?.actual = t(start, 1) }
        if elapsed >= 210 {
            s.next = av; s.stops = [av]; s.delayMinutes = 1
            s.place = Place(kind: "left", signature: "Hm", name: "Hässleholm C", at: t(start, 3.5))
        } else if elapsed >= 60 {
            s.state = .atStation; s.speed = 0; s.here = hm; s.next = av; s.stops = [hm, av]
            s.place = Place(kind: "at", signature: "Hm", name: "Hässleholm C", at: nil)
        }
        tour.trains[0].status = s
        return tour
    }

    static func tour(_ scenario: DemoScenario, now: Date) -> Tour {
        let fetched = scenario == .stale ? t(now, -4) : now
        switch scenario {
        case .noTour:
            return Tour(date: "", tours: ["M1LR09"], state: .none, current: nil, trains: [], fetchedAt: fetched)
        case .done:
            var a = status(train: "526", scenario: .running, now: now); a.state = .arrived; a.next = nil; a.stops = []; a.delayMinutes = 2
            a.place = Place(kind: "arrived", signature: "Lp", name: "Linköping C", at: t(now, -200))
            var b = status(train: "529", scenario: .running, now: now); b.state = .arrived; b.next = nil; b.stops = []; b.delayMinutes = 0
            b.destination = "Malmö C"; b.place = Place(kind: "arrived", signature: "M", name: "Malmö C", at: t(now, -10))
            return Tour(date: "", tours: ["M1L526"], state: .done, current: 1, trains: [
                Leg(train: "526", date: "", fromName: "Malmö C", toName: "Linköping C", dep: t(now, -380), arr: t(now, -212), tour: "M1L526", status: a),
                Leg(train: "529", date: "", fromName: "Linköping C", toName: "Malmö C", dep: t(now, -175), arr: t(now, -10), tour: "M1L526", status: b)
            ], fetchedAt: fetched)
        default:
            let first = status(train: "526", scenario: scenario, now: now)
            var second = status(train: "529", scenario: .notDeparted, now: now.addingTimeInterval(170 * 60))
            second.origin = "Linköping C"; second.destination = "Malmö C"
            second.place = Place(kind: "origin", signature: "Lp", name: "Linköping C", at: nil)
            second.next?.name = "Linköping C"; second.next?.track = "3"
            second.fetchedAt = fetched
            return Tour(date: "", tours: ["M1L526"], state: .active, current: 0, trains: [
                Leg(train: "526", date: "", fromName: "Malmö C", toName: "Linköping C", dep: t(now, -40), arr: t(now, 139), tour: "M1L526", status: first, carOrder: "7-6-5-4-3-1", length: 164),
                Leg(train: "529", date: "", fromName: "Linköping C", toName: "Malmö C", dep: t(now, 182), arr: t(now, 350), tour: "M1L526", status: second, carOrder: "1-3-4-5-6-7", length: 164)
            ], fetchedAt: fetched)
        }
    }
}
