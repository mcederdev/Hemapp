import Foundation
import Observation

// Appens tillstånd: min tur, ett annat tåg jag följer, och när uppgifterna hämtades.
// Hämtar bara när appen är framme (se RootView). Senaste svaret sparas och visas direkt vid start.
@MainActor @Observable
final class AppModel {
    enum Page: Hashable { case tour, other }

    var tour: Tour?
    var other: TrainStatus?
    var error: FetchError?
    var otherError: FetchError?
    var loading = false
    var page: Page = .tour
    var selection: String?          // valt tåg i turen (Leg.id), kronan bläddrar
    private var autoSelected: String?

    var follow: String? { didSet { UserDefaults.standard.set(follow, forKey: Store.Key.follow); other = nil; otherError = nil } }
    var recents: [String] { didSet { UserDefaults.standard.set(recents, forKey: Store.Key.recents) } }
    var demo: DemoScenario? { didSet { UserDefaults.standard.set(demo?.rawValue, forKey: Store.Key.demo); reset() } }
    /// Påminnelse 5 minuter före varje uppehåll (lokal notis, fungerar även när appen inte är framme)
    var stopAlerts: Bool { didSet { UserDefaults.standard.set(stopAlerts, forKey: Store.Key.stopAlerts); Task { await updateAlerts(askPermission: stopAlerts) } } }

    /// Kopplad klocka (steg 2: token i Keychain)
    var isPaired: Bool { false }
    var canFetch: Bool { demo != nil || isPaired }
    /// Ändras när något som styr hämtningen ändras, så att hämtningen startar om direkt
    var pollKey: String { "\(demo?.rawValue ?? "live")|\(follow ?? "")|\(isPaired)" }

    init() {
        let d = UserDefaults.standard
        follow = d.string(forKey: Store.Key.follow)
        recents = d.stringArray(forKey: Store.Key.recents) ?? []
        demo = d.string(forKey: Store.Key.demo).flatMap(DemoScenario.init(rawValue:))
        stopAlerts = d.object(forKey: Store.Key.stopAlerts) as? Bool ?? true
        if demo == nil {
            tour = Store.load(Tour.self, key: Store.Key.tour)
            other = Store.load(TrainStatus.self, key: Store.Key.other)
        }
        selectCurrent()
    }

    private func reset() {
        tour = nil; other = nil; error = nil; otherError = nil; selection = nil; autoSelected = nil
    }

    var source: TrainSource? {
        if let demo { return DemoSource(scenario: demo) }
        return nil
    }

    /// Hämtar min tur och (om jag följer ett annat tåg) det tåget
    func refresh() async {
        guard let source else { return }
        loading = true
        defer { loading = false }
        do {
            let t = try await source.tour()
            tour = t
            error = nil
            if demo == nil { Store.save(t, key: Store.Key.tour) }
            selectCurrent()
        } catch let e as FetchError {
            error = e
        } catch {
            self.error = .offline
        }
        if let follow {
            do {
                let s = try await source.train(follow)
                other = s
                otherError = nil
                if demo == nil { Store.save(s, key: Store.Key.other) }
            } catch let e as FetchError {
                otherError = e
            } catch {
                otherError = .offline
            }
        }
        await updateAlerts()
    }

    /// Tåget som visas på huvudsidan: det jag följer, annars turens pågående tåg
    var watchedStatus: (status: TrainStatus, endSig: String?)? {
        if follow != nil { return other.map { ($0, nil) } }
        guard let tour, let i = tour.current, tour.trains.indices.contains(i), let s = tour.trains[i].status else { return nil }
        return (s, tour.trains[i].toSig)
    }

    /// Lägger om påminnelserna efter varje hämtning, så att de följer förseningen
    func updateAlerts(askPermission: Bool = false) async {
        if askPermission { await StopAlerts.requestPermission() }
        let w = watchedStatus
        await StopAlerts.schedule(w?.status, until: w?.endSig, enabled: stopAlerts && canFetch)
    }

    /// Pågående tåg väljs automatiskt, men bara när det byts, så att kronan inte hoppar tillbaka medan man läser
    private func selectCurrent() {
        guard let tour, let i = tour.current, tour.trains.indices.contains(i) else { return }
        let id = tour.trains[i].id
        if id != autoSelected {
            autoSelected = id
            selection = id
        }
    }

    func followTrain(_ number: String) {
        let digits = number.filter(\.isNumber)
        guard !digits.isEmpty, digits.count <= 6 else { return }
        follow = digits
        recents = ([digits] + recents.filter { $0 != digits }).prefix(5).map { $0 }
        page = .tour   // det följda tåget ersätter huvudsidan
    }

    func stopFollowing() { follow = nil; page = .tour; Task { await updateAlerts() } }

    /// Hämtningstid för det som visas: serverns tid, eller sparad tid
    var fetchedAt: Date? { tour?.fetchedAt }
}
