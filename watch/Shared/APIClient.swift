import Foundation

// Pratar med servern (supabase/functions/min-tur). Adressen kommer från Config/Server.xcconfig via Info.plist.
// Klockan skickar sin token i x-watch-token. Inga andra nycklar finns i appen.
struct APIClient: TrainSource {
    var baseURL: URL
    var token: String?
    var session: URLSession = .shared

    static var configuredURL: URL? {
        (Bundle.main.object(forInfoDictionaryKey: "MinTurServerURL") as? String).flatMap { $0.isEmpty ? nil : URL(string: $0) }
    }

    func tour() async throws -> Tour {
        try await call(["action": "mine"], as: Tour.self)
    }

    func train(_ number: String) async throws -> TrainStatus {
        try await call(["action": "train", "train": number], as: TrainStatus.self)
    }

    /// Byter koden från webben mot klockans egen token
    func pair(code: String, name: String) async throws -> String {
        struct Answer: Decodable { var token: String }
        return try await call(["action": "pair_claim", "code": code, "name": name], as: Answer.self).token
    }

    /// Klockans push-adress från Apple (nil = påminnelserna är avslagna)
    func registerPush(token: String?, env: String) async throws {
        struct Ok: Decodable { var ok: Bool }
        _ = try await call(["action": "push_register", "token": token ?? NSNull(), "env": env], as: Ok.self)
    }

    /// Tåget jag följer, så att servern pushar om det också (nil = slutar följa)
    func follow(_ train: String?) async throws {
        struct Ok: Decodable { var ok: Bool }
        _ = try await call(["action": "follow", "train": train ?? NSNull()], as: Ok.self)
    }

    /// Jag har sett notisen (OK), så att servern inte upprepar den
    func ack(_ key: String) async throws {
        struct Ok: Decodable { var ok: Bool }
        _ = try await call(["action": "ack", "key": key], as: Ok.self)
    }

    /// Uppehållen som klockan har lagt egna notiser för (nyckel → ankomst), så att servern inte skickar dem också
    func armed(_ stops: [String: Date]) async throws {
        struct Ok: Decodable { var ok: Bool }
        let f = ISO8601DateFormatter()
        _ = try await call(["action": "armed", "stops": stops.mapValues { f.string(from: $0) }], as: Ok.self)
    }

    private func call<T: Decodable>(_ body: [String: Any], as: T.Type) async throws -> T {
        var req = URLRequest(url: baseURL, timeoutInterval: 20)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "content-type")
        if let token { req.setValue(token, forHTTPHeaderField: "x-watch-token") }
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        let data: Data, response: URLResponse
        do { (data, response) = try await session.data(for: req) } catch { throw FetchError.offline }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 200 {
            do { return try JSON.decoder.decode(T.self, from: data) } catch { throw FetchError.server("Kunde inte läsa svaret från servern") }
        }
        throw Self.error(status: status, data: data)
    }

    static func error(status: Int, data: Data) -> FetchError {
        let e = try? JSON.decoder.decode(ServerError.self, from: data)
        let message = e?.message ?? "Servern svarade \(status)"
        switch status {
        case 401: return .unauthorized
        case 404: return .notFound(message)
        case 400 where e?.error == "wrong_code" || e?.error == "bad_code": return .server(message)
        default: return .server(message)
        }
    }
}
