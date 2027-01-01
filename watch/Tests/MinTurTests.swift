import XCTest
@testable import MinTur

// Testar avkodning av serverns svar och texterna som visas. Inget nätverk.
final class ModelTests: XCTestCase {
    /// Riktigt svar från servern för tåg 538 den 27 december 2026 kl 14:24 (förkortat till tre uppehåll)
    static let real538 = #"""
{"train": "538", "date": "2026-12-27", "owner": "SJ", "origin": "Malmö C", "destination": "Stockholm C", "startsAt": "2026-12-27T12:07:00.000Z", "endsAt": "2026-12-27T16:39:00.000Z", "state": "at_station", "where": {"kind": "at", "signature": "Av", "name": "Alvesta"}, "lastReport": {"signature": "Av", "name": "Alvesta", "activity": "arrival", "at": "2026-12-27T13:24:57.000Z"}, "speed": null, "positionAt": "2026-12-27T13:23:51.000Z", "clockSkewSeconds": 0, "here": {"signature": "Av", "name": "Alvesta", "arrival": {"planned": "2026-12-27T13:28:00.000Z", "estimated": null, "actual": "2026-12-27T13:24:57.000Z", "canceled": false}, "departure": {"planned": "2026-12-27T13:30:00.000Z", "estimated": null, "actual": null, "canceled": false}, "track": "2", "trackChanged": false, "canceled": false}, "next": {"signature": "N", "name": "Nässjö C", "arrival": {"planned": "2026-12-27T14:02:00.000Z", "estimated": null, "actual": null, "canceled": false}, "departure": {"planned": "2026-12-27T14:03:00.000Z", "estimated": null, "actual": null, "canceled": false}, "track": "5", "trackChanged": false, "canceled": false, "kind": "arrival"}, "stops": [{"signature": "Av", "name": "Alvesta", "arrival": {"planned": "2026-12-27T13:28:00.000Z", "estimated": null, "actual": "2026-12-27T13:24:57.000Z", "canceled": false}, "departure": {"planned": "2026-12-27T13:30:00.000Z", "estimated": null, "actual": null, "canceled": false}, "track": "2", "trackChanged": false, "canceled": false}, {"signature": "N", "name": "Nässjö C", "arrival": {"planned": "2026-12-27T14:02:00.000Z", "estimated": null, "actual": null, "canceled": false}, "departure": {"planned": "2026-12-27T14:03:00.000Z", "estimated": null, "actual": null, "canceled": false}, "track": "5", "trackChanged": false, "canceled": false}, {"signature": "Tns", "name": "Tranås", "arrival": {"planned": "2026-12-27T14:26:00.000Z", "estimated": null, "actual": null, "canceled": false}, "departure": {"planned": "2026-12-27T14:27:00.000Z", "estimated": null, "actual": null, "canceled": false}, "track": "2", "trackChanged": false, "canceled": false}], "delayMinutes": -3, "partlyCanceled": false, "reasons": [], "possibleReasons": [], "fetchedAt": "2026-12-27T13:23:56.632Z"}
"""#

    func testDecodesRealServerResponse() throws {
        let s = try JSON.decoder.decode(TrainStatus.self, from: Data(Self.real538.utf8))
        XCTAssertEqual(s.train, "538")
        XCTAssertEqual(s.state, .atStation)
        XCTAssertEqual(s.place?.name, "Alvesta")
        XCTAssertEqual(s.here?.track, "2")
        XCTAssertEqual(s.next?.name, "Nässjö C")
        XCTAssertEqual(s.delayMinutes, -3)
        XCTAssertEqual(Display.headline(s), "Står i Alvesta")
        let p = try XCTUnwrap(Display.primary(s))
        XCTAssertEqual(p.title, "Avgår härifrån")
        XCTAssertEqual(p.stop.name, "Alvesta")
    }

    func testPassedTechnicalPoint() throws {
        let json = #"{"train":"526","date":"2026-12-28","state":"running","where":{"kind":"passed","signature":"Mlb","name":"Mellby","at":"2026-12-28T18:12:00.000Z","delayMinutes":0},"delayMinutes":0}"#
        let s = try JSON.decoder.decode(TrainStatus.self, from: Data(json.utf8))
        XCTAssertEqual(s.place?.delayMinutes, 0)
        XCTAssertTrue(Display.headline(s).hasPrefix("Passerade Mellby "))
    }

    func testUnknownStateAndMissingFieldsDoNotCrash() throws {
        let json = #"{"train":"1","date":"2026-12-27","state":"something_new","delayMinutes":0}"#
        let s = try JSON.decoder.decode(TrainStatus.self, from: Data(json.utf8))
        XCTAssertEqual(s.state, .unknown)
        XCTAssertNil(Display.primary(s))
    }

    func testTourRoundTripsThroughCache() throws {
        let tour = Demo.tour(.running, now: Date(timeIntervalSince1970: 1_798_000_000))
        let data = try JSON.encoder.encode(tour)
        let back = try JSON.decoder.decode(Tour.self, from: data)
        XCTAssertEqual(back.trains.map(\.train), ["526", "529"])
        XCTAssertEqual(back.state, .active)
        XCTAssertEqual(back.current, 0)
    }
}

final class DisplayTests: XCTestCase {
    func testDelayText() {
        XCTAssertEqual(Display.delayText(0), "I tid")
        XCTAssertEqual(Display.delayText(4), "+4 min")
        XCTAssertEqual(Display.delayText(-3), "3 min före")
        XCTAssertEqual(Display.delayLevel(0), .onTime)
        XCTAssertEqual(Display.delayLevel(1), .late)
        XCTAssertEqual(Display.delayLevel(3), .late)
        XCTAssertEqual(Display.delayLevel(6), .veryLate)
    }

    func testStaleAfterTwoMinutes() {
        let now = Date()
        XCTAssertFalse(Freshness.isStale(now.addingTimeInterval(-119), now: now))
        XCTAssertTrue(Freshness.isStale(now.addingTimeInterval(-121), now: now))
        XCTAssertTrue(Freshness.isStale(nil, now: now))
        XCTAssertEqual(Freshness.ageText(now.addingTimeInterval(-5), now: now), "nyss")
        XCTAssertEqual(Freshness.ageText(now.addingTimeInterval(-240), now: now), "för 4 min sedan")
    }

    func testDemoScenariosCoverEveryState() {
        let now = Date()
        XCTAssertEqual(Demo.status(train: "1", scenario: .running, now: now).state, .running)
        XCTAssertEqual(Demo.status(train: "1", scenario: .atStation, now: now).state, .atStation)
        XCTAssertEqual(Demo.status(train: "1", scenario: .notDeparted, now: now).state, .notDeparted)
        XCTAssertEqual(Demo.status(train: "1", scenario: .canceled, now: now).state, .canceled)
        XCTAssertEqual(Demo.tour(.noTour, now: now).state, .none)
        XCTAssertEqual(Demo.tour(.done, now: now).state, .done)
        XCTAssertTrue(Demo.status(train: "1", scenario: .trackChange, now: now).next?.isTrackChanged ?? false)
        XCTAssertTrue(Freshness.isStale(Demo.tour(.stale, now: now).fetchedAt, now: now))
    }

    func testPrimaryStopPerState() {
        let now = Date()
        XCTAssertEqual(Display.primary(Demo.status(train: "1", scenario: .notDeparted, now: now))?.title, "Avgår")
        XCTAssertEqual(Display.primary(Demo.status(train: "1", scenario: .running, now: now))?.title, "Nästa")
        XCTAssertNil(Display.primary(Demo.status(train: "1", scenario: .canceled, now: now)))
        XCTAssertTrue(Display.isLate(Demo.status(train: "1", scenario: .running, now: now).next?.arrival))
    }

    func testOfflineDemoThrows() async {
        do { _ = try await DemoSource(scenario: .offline).tour(); XCTFail() } catch { XCTAssertEqual(error as? FetchError, .offline) }
    }
}

// Påminnelser 6 minuter före uppehåll
final class AlertPlanTests: XCTestCase {
    let now = Date(timeIntervalSince1970: 1_798_000_000)

    func testOneAlertPerUpcomingArrivalFiveMinutesBeforeEstimatedTime() {
        let s = Demo.status(train: "526", scenario: .running, now: now)
        let plan = AlertPlan.plan(s, now: now)
        // Hässleholm kommer om 3 min (+4 sent = 7 min) → påminnelse om 1 min
        XCTAssertEqual(plan.first?.title, "Hässleholm C om 6 min")
        XCTAssertEqual(plan.first?.fireAt, now.addingTimeInterval(7 * 60 - AlertPlan.stopLead))
        XCTAssertTrue(plan.first?.body.contains("spår 3") ?? false)
        XCTAssertEqual(plan.count, 5)
    }

    func testWithoutEstimateTheCurrentDelayMovesTheAlert() {
        var s = Demo.status(train: "526", scenario: .running, now: now)
        // Ingen beräknad tid för Stockholm C (ankomst om 230 min). 4 min sent → påminnelse 229 min fram, 3 min före → 222.
        XCTAssertEqual(AlertPlan.plan(s, now: now).last?.fireAt, now.addingTimeInterval((230 + 4) * 60 - AlertPlan.stopLead))
        s.delayMinutes = -3
        XCTAssertEqual(AlertPlan.plan(s, now: now).last?.fireAt, now.addingTimeInterval((230 - 3) * 60 - AlertPlan.stopLead))
    }

    func testStopsAfterMyPartGetNoAlert() {
        let s = Demo.status(train: "526", scenario: .running, now: now)
        let plan = AlertPlan.plan(s, until: "Av", now: now)
        XCTAssertEqual(plan.map(\.title), ["Hässleholm C om 6 min", "Alvesta om 6 min"])
    }

    /// Servern och klockan delar på uppehållen, så att det aldrig blir två notiser för samma
    func testSharedWithServerPush() {
        var s = Demo.status(train: "526", scenario: .running, now: now)
        s.fetchedAt = now
        XCTAssertTrue(AlertPlan.plan(s, shared: true, now: now).isEmpty)   // servern har redan skickat, eller äldre server
        let hm = "stop|526|d|Hm|1", eta = now.addingTimeInterval(9 * 60)
        s.stops?[0].reminder = StopReminder(key: hm, eta: eta)
        s.stops?[1].reminder = StopReminder(key: "stop|526|d|Av|2", eta: now.addingTimeInterval(40 * 60))   // för långt fram
        let plan = AlertPlan.plan(s, shared: true, now: now)
        XCTAssertEqual(plan.map(\.id), [hm])
        XCTAssertEqual(plan.first?.fireAt, eta.addingTimeInterval(-6 * 60))
        XCTAssertEqual(plan.first?.title, "Hässleholm C om 6 min")
        // OK: kommer inte igen
        XCTAssertTrue(AlertPlan.plan(s, shared: true, acked: [hm], now: now).isEmpty)
        // Så nära att servern kan ha skickat: bara om klockan redan har lagt den
        let close = now.addingTimeInterval(2.5 * 60), armed = AlertPlan.nowArmed([:], scheduled: plan, now: now)
        XCTAssertTrue(AlertPlan.plan(s, shared: true, now: close).isEmpty)
        XCTAssertEqual(AlertPlan.plan(s, shared: true, armed: armed, now: close).map(\.id), [hm])
        // Har den gått kommer den inte igen, fast tåget tappar tid, och klockan ansvarar fortfarande för den
        let after = now.addingTimeInterval(3.5 * 60)
        s.stops?[0].reminder?.eta = eta.addingTimeInterval(3 * 60)
        XCTAssertTrue(AlertPlan.plan(s, shared: true, armed: armed, now: after).isEmpty)
        XCTAssertEqual(AlertPlan.nowArmed(armed, scheduled: [], now: after), armed)
        // En notis som inte har gått och inte läggs igen lämnas tillbaka till servern
        XCTAssertTrue(AlertPlan.nowArmed(armed, scheduled: [], now: close).isEmpty)
        // Gammalt svar: tåget kan ha blivit försenat, servern tar den
        s.fetchedAt = now.addingTimeInterval(-14 * 60)
        XCTAssertTrue(AlertPlan.plan(s, shared: true, now: now).isEmpty)
    }

    func testNothingForArrivedOrCanceledTrain() {
        var s = Demo.status(train: "526", scenario: .running, now: now)
        s.state = .arrived
        XCTAssertTrue(AlertPlan.plan(s, now: now).isEmpty)
        s.state = .canceled
        XCTAssertTrue(AlertPlan.plan(s, now: now).isEmpty)
    }
}

// Nedräkning till annonserad avgång (påhittade tåg)
final class CountdownTests: XCTestCase {
    let now = Date(timeIntervalSince1970: 1_798_000_000)

    func testCountsDownToAdvertisedTimeAtFirstStationAndShowsLaterTechnicalTime() {
        var s = Demo.status(train: "506", scenario: .notDeparted, now: now)
        let advertised = now.addingTimeInterval(12 * 60)
        s.next?.departure?.technical = advertised.addingTimeInterval(60)   // 18:30 annonserad, 18:31 teknisk
        let c = Display.countdown(s, now: now)
        XCTAssertEqual(c?.advertised, advertised)
        XCTAssertEqual(c?.technical, advertised.addingTimeInterval(60))
    }

    func testNoCountdownWhenLateOrFarAway() {
        let s = Demo.status(train: "526", scenario: .atStation, now: now)   // 1 min sent i demon
        XCTAssertNil(Display.countdown(s, now: now))
        let early = Demo.status(train: "506", scenario: .notDeparted, now: now)
        XCTAssertNil(Display.countdown(early, now: now.addingTimeInterval(-30 * 60)))   // mer än 20 min kvar
        XCTAssertNil(Display.countdown(Demo.status(train: "526", scenario: .running, now: now), now: now))
    }
}

// Följt tåg: ankomst till slutstationen (påhittade tåg)
final class FinalArrivalTests: XCTestCase {
    func testUsesDelayWhenNoEstimate() {
        var s = Demo.status(train: "526", scenario: .running, now: Date(timeIntervalSince1970: 1_798_000_000))
        guard var stops = s.stops, let i = stops.indices.last else { return XCTFail("inga uppehåll") }
        let planned = stops[i].arrival?.planned ?? Date()
        stops[i].arrival?.estimated = nil
        s.stops = stops
        s.delayMinutes = 4
        let f = Display.finalArrival(s)
        XCTAssertEqual(f?.eta, planned.addingTimeInterval(240))
        XCTAssertEqual(f?.delay, 4)
        XCTAssertEqual(Display.remaining(to: Date(timeIntervalSince1970: 7_000), now: Date(timeIntervalSince1970: 0)), "1 h 56 min")
    }
}

// Passerade uppehåll avkodas, och saknas de (äldre server) blir det nil
final class PassedStopsTests: XCTestCase {
    func testDecodesPassedStopsAndToleratesMissing() throws {
        let s = Demo.status(train: "526", scenario: .running, now: Date(timeIntervalSince1970: 1_798_000_000))
        XCTAssertEqual(s.passedStops?.map(\.name), ["Malmö C", "Lund C"])
        let enc = JSONEncoder(); enc.dateEncodingStrategy = .iso8601
        let dec = JSONDecoder(); dec.dateDecodingStrategy = .iso8601
        var old = s; old.passedStops = nil
        XCTAssertNil(try dec.decode(TrainStatus.self, from: enc.encode(old)).passedStops)
        XCTAssertEqual(try dec.decode(TrainStatus.self, from: enc.encode(s)).passedStops?.count, 2)
    }
}

// Stationsvyn och rastvyn (påhittade tåg)
final class MomentTests: XCTestCase {
    let start = Date(timeIntervalSince1970: 1_798_000_000)
    private func phase(_ seconds: TimeInterval) -> StationMoment.Phase? {
        let now = start.addingTimeInterval(seconds)
        return StationLogic.moment(Demo.stationTour(start: start, now: now).trains[0].status, now: now)?.phase
    }

    func testStationPhasesInOrder() {
        XCTAssertEqual(phase(10), .arriving)
        XCTAssertEqual(phase(70), .departing)
        XCTAssertEqual(phase(95), .final)
        XCTAssertEqual(phase(125), .now)        // avgången rapporteras med fördröjning: inte "sen" direkt
        XCTAssertEqual(phase(190), .overdue)
        XCTAssertNil(phase(220))                // har gått, långt till nästa: vanliga kortet
    }

    func testArrivalNotReportedYet() {
        let s = Demo.stationTour(start: start, now: start).trains[0].status
        XCTAssertEqual(StationLogic.moment(s, now: start.addingTimeInterval(80))?.phase, .due)
        XCTAssertNil(StationLogic.moment(s, now: start.addingTimeInterval(-6 * 60)))
    }

    func testStationContent() {
        let now = start.addingTimeInterval(70)
        let m = StationLogic.moment(Demo.stationTour(start: start, now: now).trains[0].status, now: now)
        XCTAssertEqual(m?.target, start.addingTimeInterval(120))
        XCTAssertEqual(m?.dwellMinutes, 1)
        XCTAssertEqual(m?.technical, start.addingTimeInterval(180))
        XCTAssertEqual(m?.nextName, "Alvesta")
    }

    func testOnlyMyPartOfTheTrain() {
        let s = Demo.stationTour(start: start, now: start).trains[0].status
        XCTAssertNil(StationLogic.moment(s, from: "Av", now: start))         // jag kliver på först i Alvesta
        XCTAssertNil(StationLogic.moment(s, until: "Hm", now: start)?.dwellMinutes)   // jag kliver av här
        let at = Demo.stationTour(start: start, now: start.addingTimeInterval(70)).trains[0].status
        XCTAssertNil(StationLogic.moment(at, until: "Hm", now: start.addingTimeInterval(70)))
    }

    func testBreakFromArrivalUntilIMustLeave() throws {
        let tour = Demo.restTour(start: start, now: start)
        let b = try XCTUnwrap(BreakLogic.current(tour.breaks, now: start))
        XCTAssertFalse(BreakLogic.isSoon(b, now: start))
        XCTAssertTrue(BreakLogic.isSoon(b, now: start.addingTimeInterval(61)))
        XCTAssertNil(BreakLogic.current(tour.breaks, now: start.addingTimeInterval(360)))
        XCTAssertEqual(BreakLogic.host(b, in: tour), tour.trains[1].id)
        XCTAssertEqual(BreakLogic.boarding(tour.trains[1]).track, "4")
        let alert = AlertPlan.breaks(tour, now: start)
        XCTAssertEqual(alert.map(\.fireAt), [start.addingTimeInterval(60)])
        XCTAssertTrue(alert.first?.body.contains("spår 4") ?? false)
    }

    func testDecodesBreaksFromServer() throws {
        let json = #"{"date":"2026-12-28","tours":["M1L526"],"state":"active","current":0,"trains":[],"breaks":[{"kind":"rast","start":"2026-12-28T09:05:00.000Z","leaveAt":"2026-12-28T09:58:00.000Z","next":"527|2026-12-28","nextTrain":"527","nextDep":"2026-12-28T10:05:00.000Z","lateMinutes":0,"showFrom":"2026-12-28T08:56:00.000Z"}],"fetchedAt":"2026-12-28T09:00:00.000Z"}"#
        let t = try JSON.decoder.decode(Tour.self, from: Data(json.utf8))
        XCTAssertEqual(t.breaks?.first?.next, "527|2026-12-28")
        XCTAssertNotNil(BreakLogic.current(t.breaks, now: JSON.parseDate("2026-12-28T09:00:00.000Z")!))
    }
}

final class ExchangeTests: XCTestCase {
    func testExchangeText() throws {
        let json = #"{"signature":"Lu","name":"Lund C","arrival":null,"departure":null,"exchange":"boarding"}"#
        var stop = try JSON.decoder.decode(Stop.self, from: Data(json.utf8))
        XCTAssertEqual(stop.exchangeText, "Endast påstigande")
        stop.exchange = "alighting"
        XCTAssertEqual(stop.exchangeText, "Endast avstigande")
        stop.exchange = nil
        XCTAssertNil(stop.exchangeText)
    }

    func testDepartureNeverBeforeArrival() {
        let now = Date()
        var s = Demo.status(train: "1", scenario: .running, now: now)
        s.next = Demo.stop("Lu", "Lund C", arr: now.addingTimeInterval(60), dep: now.addingTimeInterval(120), track: "1")
        s.stops = [s.next!]; s.delayMinutes = 3
        let m = StationLogic.moment(s, now: now)
        XCTAssertEqual(m?.phase, .arriving)
        XCTAssertEqual(m?.shownDeparture, m?.target)
    }

    func testSide() throws {
        var stop = try JSON.decoder.decode(Stop.self, from: Data(#"{"signature":"X","name":"X","side":"H"}"#.utf8))
        XCTAssertEqual(stop.sideText, "Hö")
        stop.side = "V"
        XCTAssertEqual(stop.sideText, "Vä")
        stop.side = nil
        XCTAssertNil(stop.sideText)
    }

    func testSpeedSlotAlternates() {
        XCTAssertNil(Display.speedSlot(speed: nil, warning: nil, tick: 0))
        XCTAssertEqual(Display.speedSlot(speed: "187 km/h", warning: nil, tick: 1)?.text, "187 km/h")
        XCTAssertEqual(Display.speedSlot(speed: "187 km/h", warning: "Plf: 177m", tick: 0)?.text, "187 km/h")
        XCTAssertEqual(Display.speedSlot(speed: "187 km/h", warning: "Plf: 177m", tick: 1)?.isWarning, true)
        XCTAssertEqual(Display.speedSlot(speed: nil, warning: "Plf: 177m", tick: 0)?.isWarning, true)
        XCTAssertEqual(Display.speedSlot(speed: "187 km/h", warning: "Plf: 177m", tick: 0, still: true)?.isWarning, true)
    }

    func testShortPlatform() throws {
        var stop = try JSON.decoder.decode(Stop.self, from: Data(#"{"signature":"Hö","name":"Höör","platform":{"length":177,"train":328,"short":true}}"#.utf8))
        XCTAssertTrue(stop.isShortPlatform)
        XCTAssertEqual(stop.shortPlatformText, "Kort plattform 177 m · tåg 328 m")
        XCTAssertEqual(stop.shortPlatformCompact, "Plf: 177m")
        XCTAssertNil(stop.platformUnknownText)
        stop.platform = PlatformInfo(length: 312, train: nil, short: false)
        XCTAssertFalse(stop.isShortPlatform)
        XCTAssertNil(stop.shortPlatformText)
        XCTAssertEqual(stop.platformUnknownText, "Plattform 312 m · tåglängd okänd")
        stop.platform = nil
        XCTAssertNil(stop.shortPlatformText)
        XCTAssertNil(stop.platformUnknownText)
    }
}

final class DisruptionTests: XCTestCase {
    func testDecodesFromServer() throws {
        let json = #"{"id":"O1","major":true,"title":"Signalfel","text":null,"place":"Alvesta","eta":"2026-12-28T13:28:00.000Z","until":null}"#
        let d = try JSON.decoder.decode(Disruption.self, from: Data(json.utf8))
        XCTAssertEqual(d.place, "Alvesta")
        XCTAssertNil(d.until)
    }

    func testReasonHeading() throws {
        func reason(_ extra: String) throws -> PossibleReason {
            try JSON.decoder.decode(PossibleReason.self, from: Data(#"{"code":"JDM","text":"Fordonsfel"\#(extra)}"#.utf8))
        }
        XCTAssertEqual(try reason("").heading, "Möjlig orsak")
        XCTAssertEqual(try reason(#","own":true"#).heading, "Orsakat av det här tåget")
        XCTAssertEqual(try reason(#","train":"1073""#).heading, "Tåg 1073")
    }

    func testBoardingOnlyShowsDeparture() {
        let s = Demo.status(train: "526", scenario: .disruption, now: .now)
        XCTAssertEqual(Display.primary(s)?.time, s.next?.departure)
        XCTAssertEqual(Display.warning(s)?.place, "Alvesta")
        XCTAssertTrue(AlertPlan.plan(s).first?.body.hasPrefix("Avgång") == true)
    }
}

// Serverns felsvar blir rätt fel i appen (401 visar kopplingen igen)
final class APIClientTests: XCTestCase {
    func testErrorMapping() {
        XCTAssertEqual(APIClient.error(status: 401, data: Data(#"{"error":"unauthorized","message":"Inte kopplad eller inte inloggad"}"#.utf8)), .unauthorized)
        XCTAssertEqual(APIClient.error(status: 404, data: Data(#"{"error":"not_found","message":"Tåg 99999 hittades inte i går eller i dag"}"#.utf8)), .notFound("Tåg 99999 hittades inte i går eller i dag"))
        XCTAssertEqual(APIClient.error(status: 400, data: Data(#"{"error":"wrong_code","message":"Fel kod"}"#.utf8)), .server("Fel kod"))
        XCTAssertEqual(APIClient.error(status: 502, data: Data()), .server("Servern svarade 502"))
    }

    func testDecodesMineResponseWithoutTrains() throws {
        let json = #"{"date":"2026-12-27","tours":["M1LR09"],"state":"none","current":null,"trains":[],"fetchedAt":"2026-12-27T13:30:00.000Z"}"#
        let t = try JSON.decoder.decode(Tour.self, from: Data(json.utf8))
        XCTAssertEqual(t.state, TourState.none)
        XCTAssertEqual(t.tours, ["M1LR09"])
        XCTAssertTrue(t.trains.isEmpty)
    }
}

// Urtavlorna Instrument och Avskalad: vad den stora siffran och mätaren visar
final class FaceTests: XCTestCase {
    let now = Date(timeIntervalSince1970: 1_798_000_000)

    func testMinutesRoundUpAndNeverNegative() {
        XCTAssertEqual(FaceLogic.minutesLeft(to: now.addingTimeInterval(12 * 60 + 10), now: now), 13)
        XCTAssertEqual(FaceLogic.minutesLeft(to: now.addingTimeInterval(12 * 60), now: now), 12)
        XCTAssertEqual(FaceLogic.minutesLeft(to: now.addingTimeInterval(-30), now: now), 0)
    }

    func testBigNumberAndTicks() {
        XCTAssertEqual(FaceLogic.bigNumber(12), "12")
        XCTAssertEqual(FaceLogic.bigNumber(99), "99")
        XCTAssertEqual(FaceLogic.bigNumber(125), "2:05")
        XCTAssertEqual(FaceLogic.litTicks(12), 12)
        XCTAssertEqual(FaceLogic.litTicks(140), 60)
        XCTAssertEqual(FaceLogic.litTicks(-3), 0)
    }

    func testTargetWhileRunningIsNextArrivalWithEstimate() throws {
        let s = Demo.status(train: "526", scenario: .running, now: now)   // Hässleholm om 3 min, beräknat +4
        let t = try XCTUnwrap(FaceLogic.target(s))
        XCTAssertEqual(t.stop.name, "Hässleholm C")
        XCTAssertFalse(t.isDeparture)
        XCTAssertEqual(FaceLogic.minutesLeft(to: t.time, now: now), 7)
    }

    func testTargetBeforeDepartureIsDeparture() throws {
        let s = Demo.status(train: "526", scenario: .notDeparted, now: now)
        let t = try XCTUnwrap(FaceLogic.target(s))
        XCTAssertTrue(t.isDeparture)
        XCTAssertEqual(FaceLogic.minutesLeft(to: t.time, now: now), 12)
    }

    func testNoTargetWhenCanceled() {
        XCTAssertNil(FaceLogic.target(Demo.status(train: "526", scenario: .canceled, now: now)))
    }

    func testSideWordsAndDelay() {
        XCTAssertEqual(FaceLogic.sideWord("V"), "Vänster")
        XCTAssertEqual(FaceLogic.sideWord("H"), "Höger")
        XCTAssertNil(FaceLogic.sideWord(nil))
        XCTAssertEqual(FaceLogic.delayShort(4), "+4")
        XCTAssertNil(FaceLogic.delayShort(0))
    }

    /// Ringen ska fylla ytan men aldrig nå texterna i de nedre hörnen (46 mm, 42 mm och liten yta)
    func testDialIsLargeButClearOfCornerTexts() {
        for size in [CGSize(width: 204, height: 190), CGSize(width: 183, height: 170), CGSize(width: 183, height: 140)] {
            for corner in [CGSize(width: 60, height: 17), CGSize(width: 60, height: 33), CGSize(width: 54, height: 31)] {
                let r = FaceLogic.dialRadius(in: size, corner: corner)
                let distance = hypot(size.width / 2 - corner.width, size.height - corner.height - r)
                XCTAssertGreaterThanOrEqual(distance, r + 3.99)
                XCTAssertLessThanOrEqual(r, size.width / 2 - 4)
                XCTAssertLessThanOrEqual(r, size.height / 2)
                XCTAssertGreaterThan(r, size.height * 0.39)
            }
        }
        XCTAssertEqual(FaceLogic.dialRadius(in: CGSize(width: 204, height: 190)), 95)
        XCTAssertEqual(FaceLogic.dialRadius(in: .zero), 0)
    }

    func testDigitFillsAreaButFitsWidth() {
        let area = CGSize(width: 192, height: 125)
        XCTAssertLessThanOrEqual(FaceLogic.digitSize("14", in: area) * 1.3, area.width + 0.01)
        XCTAssertEqual(FaceLogic.digitSize("9", in: area), 125 / 0.74, accuracy: 0.01)   // en siffra begränsas av höjden
        XCTAssertGreaterThan(FaceLogic.digitSize("14", in: area), FaceLogic.digitSize("1:05", in: area))
    }

    func testBreakLabelOnClockRow() {
        var b = Break(kind: "rast", start: now, leaveAt: now.addingTimeInterval(20 * 60), next: "x", nextTrain: "529")
        XCTAssertEqual(BreakLogic.label(b, now: now), "Rast")
        XCTAssertEqual(BreakLogic.label(b, now: now.addingTimeInterval(16 * 60)), "Dags att gå")
        b.kind = "disp"
        XCTAssertEqual(BreakLogic.label(b, now: now), "Disp")
    }

    func testCarOrder() throws {
        XCTAssertEqual(CarOrder.cars("7-6-5-4-3-1"), ["7", "6", "5", "4", "3", "1"])
        XCTAssertEqual(CarOrder.cars("Lok-9-8"), ["Lok", "9", "8"])
        XCTAssertEqual(CarOrder.cars(nil), [])
        XCTAssertEqual(CarOrder.arrow("7-6-5-4-3-1"), "1 → 7")
        XCTAssertEqual(CarOrder.arrow("1-3-4-5-6-7"), "7 → 1")
        XCTAssertEqual(CarOrder.arrow("Lok-9-8-7-6-5-4-3-2"), "2 → 9")
        XCTAssertEqual(CarOrder.arrow("3"), "3")
        XCTAssertNil(CarOrder.arrow(nil))
        XCTAssertEqual(CarOrder.spoken("7-6-1"), "Vagnsordning, vagn 7 först, vagn 1 sist")
        // Fältet avkodas från servern och saknas i äldre svar
        let leg = try JSON.decoder.decode(Leg.self, from: Data(#"{"train":"538","date":"2026-12-31","carOrder":"7-6-5-4-3-1"}"#.utf8))
        XCTAssertEqual(leg.carOrder, "7-6-5-4-3-1")
        XCTAssertNil(try JSON.decoder.decode(Leg.self, from: Data(#"{"train":"538","date":"2026-12-31"}"#.utf8)).carOrder)
        // Egen sida bara för första tåget innan det har gått
        var s = try JSON.decoder.decode(TrainStatus.self, from: Data(ModelTests.real538.utf8))
        s.state = .notDeparted
        var first = leg; first.status = s
        XCTAssertTrue(CarOrder.showsFirstPage(first, index: 0))
        // Utan matchande station: tågets nästa avgång (namn och spår därifrån)
        XCTAssertEqual(CarOrder.boarding(first).name, s.next?.name)
        XCTAssertEqual(CarOrder.boarding(first).track, s.next?.track)
        XCTAssertFalse(CarOrder.showsFirstPage(first, index: 1))
        first.status?.state = .running
        XCTAssertFalse(CarOrder.showsFirstPage(first, index: 0))
    }

    func testFollowedTrainCarOrderAndLength() throws {
        XCTAssertEqual(CarOrder.lengthText(164), "164m")
        XCTAssertNil(CarOrder.lengthText(nil))
        XCTAssertNil(CarOrder.lengthText(0))
        let s = try JSON.decoder.decode(TrainStatus.self, from: Data(#"{"train":"538","date":"2027-01-01","state":"not_departed","delayMinutes":0,"carOrder":"7-6-5-4-3-1","length":164}"#.utf8))
        XCTAssertEqual(s.carOrder, "7-6-5-4-3-1")
        XCTAssertEqual(s.length, 164)
        let old = try JSON.decoder.decode(TrainStatus.self, from: Data(#"{"train":"538","date":"2027-01-01","state":"not_departed","delayMinutes":0}"#.utf8))
        XCTAssertNil(old.carOrder)
        XCTAssertNil(old.length)
    }
}
