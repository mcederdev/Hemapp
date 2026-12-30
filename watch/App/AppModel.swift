import Foundation
import Observation

// Appens tillstånd: min tur, ett annat tåg jag följer, och när uppgifterna hämtades.
// Hämtar bara när appen är framme (se RootView). Senaste svaret sparas och visas direkt vid start.
@MainActor @Observable
final class AppModel {
    /// Layout (urtavla) till vänster, Min tur i mitten, Annat tåg till höger
    enum Page: Hashable { case layout, tour, other }

    var tour: Tour?
    var other: TrainStatus?
    var error: FetchError?
    var otherError: FetchError?
    var loading = false
    var page: Page = .tour
    var selection: String?          // valt tåg i turen (Leg.id), kronan bläddrar
    var alert: AlertInfo?           // varning som visas över hela skärmen tills jag trycker OK
    private var autoSelected: String?

    var follow: String? { didSet { UserDefaults.standard.set(follow, forKey: Store.Key.follow); other = nil; otherError = nil } }
    /// Vald urtavla. Ordinarie är dagens design.
    var face: WatchFace { didSet { UserDefaults.standard.set(face.rawValue, forKey: Store.Key.face) } }
    var recents: [String] { didSet { UserDefaults.standard.set(recents, forKey: Store.Key.recents) } }
    var demo: DemoScenario? { didSet { UserDefaults.standard.set(demo?.rawValue, forKey: Store.Key.demo); demoStart = .now; reset() } }
    private var demoStart = Date.now   // rast- och stationsdemot spelas upp från när det valdes
    /// Påminnelse 5 minuter före varje uppehåll (lokal notis, fungerar även när appen inte är framme)
    var stopAlerts: Bool {
        didSet {
            UserDefaults.standard.set(stopAlerts, forKey: Store.Key.stopAlerts)
            Task {
                await updateAlerts(askPermission: stopAlerts)
                if isPaired && demo == nil { if stopAlerts { await Push.register() } else { await Push.turnOff() } }
            }
        }
    }
    /// Servern skickar påminnelserna som push (se Push.swift). Då lägger klockan inga egna, så att de inte kommer dubbelt.
    var serverPush: Bool { demo == nil && isPaired && tour?.push == true }
    private var pushRegistered = false

    /// Klockans token från kopplingen, bara i Keychain
    private(set) var token: String? = Keychain.read()
    var isPaired: Bool { token != nil }
    var canFetch: Bool { demo != nil || isPaired }
    /// Ändras när något som styr hämtningen ändras, så att hämtningen startar om direkt
    var pollKey: String { "\(demo?.rawValue ?? "live")|\(follow ?? "")|\(isPaired)" }

    init() {
        let d = UserDefaults.standard
        follow = d.string(forKey: Store.Key.follow)
        recents = d.stringArray(forKey: Store.Key.recents) ?? []
        face = d.string(forKey: Store.Key.face).flatMap(WatchFace.init(rawValue:)) ?? .standard
        // För skärmbilder i simulatorn: starta på en annan sida med -startPage layout
        if d.string(forKey: "startPage") == "layout" { page = .layout }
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
        if let demo { return DemoSource(scenario: demo, start: demoStart) }
        if let token, let url = APIClient.configuredURL { return APIClient(baseURL: url, token: token) }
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
            if e == .unauthorized { unpair(); return }   // borttagen på webben: visa kopplingen igen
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
        // En gång per start: be Apple om push-adressen och skicka den till servern
        if demo == nil, isPaired, stopAlerts, !pushRegistered {
            pushRegistered = true
            await Push.register()
        }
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
        // Servern skickar uppehållen som push, men "dags att gå" efter rasten lägger klockan alltid själv
        let on = stopAlerts && canFetch
        let stops = on && !serverPush ? AlertPlan.plan(w?.status, until: w?.endSig) : []
        await StopAlerts.schedule(stops, breaks: on ? AlertPlan.breaks(tour) : [], train: w?.status.train)
    }

    /// Pågående tåg väljs automatiskt, men bara när det byts, så att kronan inte hoppar tillbaka medan man läser
    private func selectCurrent() {
        guard let tour, let i = tour.current, tour.trains.indices.contains(i) else { return }
        let id = BreakLogic.current(tour.breaks).flatMap { BreakLogic.host($0, in: tour) } ?? tour.trains[i].id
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
        if demo == nil && isPaired { Task { await Push.follow(digits) } }
    }

    /// Kopplar klockan med koden från webben. Kastar FetchError med text att visa.
    func pair(code: String, name: String) async throws {
        guard let url = APIClient.configuredURL else { throw FetchError.server("Serveradressen saknas i appen") }
        let token = try await APIClient(baseURL: url, token: nil).pair(code: code, name: name)
        guard Keychain.save(token) else { throw FetchError.server("Kunde inte spara kopplingen") }
        tour = nil; other = nil; error = nil; otherError = nil
        demo = nil
        self.token = token
        pushRegistered = false
    }

    /// Glömmer kopplingen på klockan (ta också bort klockan på webben om den inte redan är borttagen)
    func unpair() {
        Keychain.delete()
        token = nil
        tour = nil; other = nil
        Store.save(Optional<Tour>.none, key: Store.Key.tour)
        Store.save(Optional<TrainStatus>.none, key: Store.Key.other)
        Task { await updateAlerts() }
    }

    func stopFollowing() {
        follow = nil; page = .tour
        Task {
            await updateAlerts()
            if demo == nil && isPaired { await Push.follow(nil) }
        }
    }

    /// Hämtningstid för det som visas: serverns tid, eller sparad tid
    var fetchedAt: Date? { tour?.fetchedAt }
}
