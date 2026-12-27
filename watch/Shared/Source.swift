import Foundation

enum FetchError: Error, Equatable, Sendable {
    case offline              // inget nät
    case unauthorized         // klockan är inte kopplad (eller borttagen på webben)
    case notFound(String)     // tågnumret finns inte
    case server(String)       // fel på servern eller hos Trafikverket

    var text: String {
        switch self {
        case .offline: return "Inget nät"
        case .unauthorized: return "Inte kopplad"
        case .notFound(let m), .server(let m): return m
        }
    }
}

/// Var uppgifterna kommer ifrån: servern, eller påhittade tåg i demoläget
protocol TrainSource: Sendable {
    func tour() async throws -> Tour
    func train(_ number: String) async throws -> TrainStatus
}
