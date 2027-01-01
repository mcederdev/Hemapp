import Foundation

// Svaret från servern (supabase/functions/min-tur). Klockan räknar inget själv, den visar bara detta.
// Fält som servern inte skickar blir nil, så att ett nytt fält på servern aldrig får appen att krascha.

enum TrainState: String, Codable, Sendable {
    case notDeparted = "not_departed"
    case running
    case atStation = "at_station"
    case arrived
    case canceled
    case unknown

    init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = TrainState(rawValue: raw) ?? .unknown
    }
}

struct StopTime: Codable, Hashable, Sendable {
    var planned: Date?
    var estimated: Date?
    var actual: Date?
    var technical: Date?      // tågets tekniska tid, kan vara senare än den annonserade (planned)
    var canceled: Bool?

    /// Den bästa tiden vi har: verklig, annars beräknad, annars tidtabell
    var best: Date? { actual ?? estimated ?? planned }
}

/// Serverns beräknade ankomst och notisens nyckel, för klockans egen påminnelse
struct StopReminder: Codable, Hashable, Sendable {
    var key: String
    var eta: Date
}

/// Plattformens nyttjandelängd (SJ:s register) och tågets längd från vagnsordningen. train nil = okänd.
struct PlatformInfo: Codable, Hashable, Sendable {
    var length: Int
    var train: Int?
    var short: Bool?
}

struct Stop: Codable, Hashable, Sendable {
    var signature: String
    var name: String
    var arrival: StopTime?
    var departure: StopTime?
    var track: String?
    var trackChanged: Bool?
    var canceled: Bool?
    var kind: String?
    var exchange: String? = nil   // boarding = endast påstigande, alighting = endast avstigande

    var reminder: StopReminder? = nil
    var side: String? = nil       // plattformens sida i färdriktningen: H, V eller B (båda)
    var platform: PlatformInfo? = nil

    /// Tåget är längre än plattformen (bara när båda längderna är kända)
    var isShortPlatform: Bool { platform?.short == true }
    /// Varningen: "Kort plattform 177 m · tåg 328 m"
    var shortPlatformText: String? {
        guard let p = platform, p.short == true, let t = p.train else { return nil }
        return "Kort plattform \(p.length) m · tåg \(t) m"
    }
    /// Kort form för urtavlorna, röd: "Plf: 177m" (Magnus)
    var shortPlatformCompact: String? {
        guard let p = platform, p.short == true, p.train != nil else { return nil }
        return "Plf: \(p.length)m"
    }
    /// Plattformens längd när tågets längd inte är känd: då varnar appen inte, utan visar att den saknas
    var platformUnknownText: String? {
        guard let p = platform, p.train == nil else { return nil }
        return "Plattform \(p.length) m · tåglängd okänd"
    }

    var sideText: String? {
        switch side {
        case "H": return "Hö"
        case "V": return "Vä"
        case "B": return "Hö+Vä"
        default: return nil
        }
    }
    /// För uppläsning
    var sideLabel: String {
        switch side {
        case "H": return ", höger sida"
        case "V": return ", vänster sida"
        case "B": return ", båda sidorna"
        default: return ""
        }
    }

    var exchangeText: String? {
        switch exchange {
        case "boarding": return "Endast påstigande"
        case "alighting": return "Endast avstigande"
        default: return nil
        }
    }
    /// Tiden som visas: vid bara påstigning är det avgången som är annonserad, ankomsten är ungefärlig
    var shownTime: StopTime? { exchange == "boarding" ? departure ?? arrival : arrival ?? departure }
    var isTrackChanged: Bool { trackChanged ?? false }
    var isCanceled: Bool { canceled ?? false }
}

struct Place: Codable, Hashable, Sendable {
    var kind: String?         // i "where" (at, near, origin, arrived …). Saknas i "lastReport".
    var signature: String?
    var name: String?
    var at: Date?
    var activity: String?     // i "lastReport": arrival eller departure
    var delayMinutes: Int?    // i "where" när kind är passed (driftplats som Mellby)
}

struct PossibleReason: Codable, Hashable, Sendable {
    var code: String
    var text: String
    var place: String?
    var at: Date?
    var placeName: String? = nil
    var own: Bool? = nil       // händelsen är kopplad till just det här tåget
    var train: String? = nil   // händelsen är kopplad till ett annat tåg

    var heading: String {
        if own == true { return "Orsakat av det här tåget" }
        if let train { return "Tåg \(train)" }
        return "Möjlig orsak"
    }
}

/// En pågående störning på den del av sträckan som är kvar
struct Disruption: Codable, Hashable, Sendable {
    var id: String
    var major: Bool?           // Trafikverket har gått ut med ett meddelande
    var title: String
    var text: String?
    var place: String
    var eta: Date?             // när tåget når platsen
    var until: Date?           // när den väntas vara över
}

struct TrainStatus: Codable, Hashable, Sendable {
    var train: String
    var date: String
    var owner: String?
    var origin: String?
    var destination: String?
    var startsAt: Date?
    var endsAt: Date?
    var state: TrainState
    var place: Place?
    var lastReport: Place?
    var speed: Int?
    var positionAt: Date?
    var here: Stop?
    var next: Stop?
    var stops: [Stop]?
    var delayMinutes: Int
    var partlyCanceled: Bool?
    var beyondData: Bool?
    var reasons: [String]?
    var possibleReasons: [PossibleReason]?
    var fetchedAt: Date?
    var disruptions: [Disruption]? = nil   // äldre server: saknas
    var passedStops: [Stop]? = nil   // uppehåll tåget redan har lämnat (äldre server: saknas)
    var carOrder: String? = nil      // vagnsordningen vid nästa avgång, främsta först (äldre server: saknas)
    var length: Int? = nil           // tåglängd i meter, bara när den är känd (X2)

    enum CodingKeys: String, CodingKey {
        case train, date, owner, origin, destination, startsAt, endsAt, state
        case place = "where"
        case lastReport, speed, positionAt, here, next, stops, delayMinutes, partlyCanceled, beyondData, reasons, possibleReasons, fetchedAt, passedStops, disruptions, carOrder, length
    }
}

/// Ett tåg i min tur, med min del av sträckan
struct Leg: Codable, Hashable, Identifiable, Sendable {
    var train: String
    var date: String
    var fromName: String?
    var toName: String?
    var fromSig: String?      // där min del av tåget börjar
    var toSig: String?        // där min del av tåget slutar (Trafikverkets signatur)
    var dep: Date?
    var arr: Date?
    var tour: String?
    var status: TrainStatus?
    var error: String?
    var done: Bool? = nil     // jag är framme där min del slutar, även om tåget kör vidare
    var carOrder: String? = nil   // vagnsordningen där jag kliver på, främsta först: "7-6-5-4-3-1"
    var length: Int? = nil        // tåglängd i meter där jag kliver på, bara när den är känd (X2)

    var id: String { "\(train)|\(date)" }
}

/// En rast i turen, med tåget som kommer efter
struct Break: Codable, Hashable, Identifiable, Sendable {
    var kind: String          // rast eller disp
    var start: Date
    var leaveAt: Date         // rastens slut: då måste jag gå till tåget
    var showFrom: Date?       // från då visas rastvyn (min ankomst)
    var lateMinutes: Int?     // så mycket kortare blev rasten för att jag kom sent
    var next: String          // Leg.id för nästa tåg
    var nextTrain: String
    var nextDep: Date?

    var id: String { "\(next)|\(start.timeIntervalSince1970)" }
}

enum TourState: String, Codable, Sendable {
    case none, active, done, unknown
    init(from decoder: Decoder) throws {
        self = TourState(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .unknown
    }
}

struct Tour: Codable, Hashable, Sendable {
    var date: String
    var tours: [String]
    var state: TourState
    var current: Int?
    var trains: [Leg]
    var fetchedAt: Date?
    /// Servern har levererat push till klockan, så klockans egna påminnelser behövs inte
    var push: Bool? = nil
    var breaks: [Break]? = nil   // äldre server: saknas
}

struct ServerError: Codable, Error, Sendable {
    var error: String
    var message: String?
}

enum JSON {
    /// Servern skickar ISO 8601 i UTC med millisekunder, t.ex. 2026-12-27T13:24:57.000Z
    static let decoder: JSONDecoder = {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .custom { decoder in
            let text = try decoder.singleValueContainer().decode(String.self)
            if let date = parseDate(text) { return date }
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Okänt datum: \(text)"))
        }
        return d
    }()

    static let encoder: JSONEncoder = {
        let e = JSONEncoder()
        e.dateEncodingStrategy = .custom { date, encoder in
            var c = encoder.singleValueContainer()
            try c.encode(formatDate(date))
        }
        return e
    }()

    static func parseDate(_ text: String) -> Date? {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = f.date(from: text) { return d }
        f.formatOptions = [.withInternetDateTime]
        return f.date(from: text)
    }

    static func formatDate(_ date: Date) -> String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f.string(from: date)
    }
}
