import Foundation

// Senaste svaret sparas, så att appen (och senare widgeten) visar något direkt vid start, även utan nät.
// Widgeten läser samma data via en App Group (läggs till i steg 4). Tills dess används appens egna inställningar.
enum Store {
    static let appGroup = "group.se.mcederdev.mintur"
    static var defaults: UserDefaults { UserDefaults(suiteName: appGroup) ?? .standard }

    static func save<T: Encodable>(_ value: T?, key: String) {
        guard let value, let data = try? JSON.encoder.encode(value) else { defaults.removeObject(forKey: key); return }
        defaults.set(data, forKey: key)
    }

    static func load<T: Decodable>(_ type: T.Type, key: String) -> T? {
        guard let data = defaults.data(forKey: key) else { return nil }
        return try? JSON.decoder.decode(type, from: data)
    }

    enum Key {
        static let tour = "tour"
        static let other = "otherTrain"
        static let follow = "followTrain"
        static let recents = "recentTrains"
        static let demo = "demoScenario"
        static let stopAlerts = "stopAlerts"
        static let face = "watchFace"
        static let acked = "ackedAlerts"
        static let armed = "armedAlerts"
    }
}
