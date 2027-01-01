import SwiftUI

// Min tur: ett tåg per skärm i turens ordning. Pågående tåg väljs automatiskt, kronan bläddrar.
struct TourPage: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        content
            // Tågnumret står litet på klockans rad, i samma läge för alla urtavlor och kort
            .overlay { if let row = clockRow { row } }
            // Ingen rubrik och ingen verktygsrad, så att korten börjar direkt under klockslaget.
            // Turens lista ligger på sida två (Annat tåg).
            .navigationTitle("")
            .toolbar(clockRow == nil ? .automatic : .hidden, for: .navigationBar)
            .navigationDestination(for: Leg.self) { leg in DetailView(leg: leg) }
    }

    /// Raden bredvid klockslaget för kortet som visas. Nil när inget kort visas (hämtar, ingen tur, fel).
    private var clockRow: ClockRow? {
        if model.follow != nil {
            return model.other.map { ClockRow(train: $0.train, fetchedAt: $0.fetchedAt, error: model.otherError) }
        }
        guard let tour = model.tour, tour.state != .none else { return nil }
        let current = tour.current.flatMap { tour.trains.indices.contains($0) ? tour.trains[$0] : nil }
        guard let leg = tour.trains.first(where: { $0.id == model.selection }) ?? current ?? tour.trains.first else { return nil }
        return ClockRow(train: leg.train, breaks: (tour.breaks ?? []).filter { BreakLogic.host($0, in: tour) == leg.id },
                        fetchedAt: leg.status?.fetchedAt ?? tour.fetchedAt, error: model.error)
    }

    @ViewBuilder private var content: some View {
        if model.follow != nil {
            FollowedTrainView()
        } else if let tour = model.tour {
            switch tour.state {
            case .none:
                NoTourView(tours: tour.tours, error: model.error, fetchedAt: tour.fetchedAt)
            default:
                trains(tour)
            }
        } else if let error = model.error {
            MessageView(icon: error == .offline ? "wifi.slash" : "exclamationmark.triangle", title: error.text,
                        text: error == .offline ? "Inga sparade uppgifter än. Försöker igen var 15:e sekund." : "Försöker igen var 15:e sekund.")
        } else {
            LoadingView()
        }
    }

    private func trains(_ tour: Tour) -> some View {
        @Bindable var model = model
        // Ett kort per skärm, kronan bläddrar. Den inbyggda vertikala sidvyn ger varje kort hela sidan,
        // så nästa tåg tittar aldrig fram i nederkanten.
        return TabView(selection: $model.selection) {
            ForEach(Array(tour.trains.enumerated()), id: \.element.id) { i, leg in
                NavigationLink(value: leg) {
                    let breaks = (tour.breaks ?? []).filter { BreakLogic.host($0, in: tour) == leg.id }
                    NowCard(leg: leg, index: i, count: tour.trains.count, tourDone: tour.state == .done,
                            breaks: breaks, breakLeg: breaks.contains { $0.next == leg.id } ? leg : nil)
                }
                .buttonStyle(.plain)
                .tag(Optional(leg.id))
                // Vagnsordningen på en egen sida under första tågets kort, bara innan det har gått
                if CarOrder.showsFirstPage(leg, index: i) {
                    CarOrderPage(leg: leg).tag(Optional("vagnar|\(leg.id)"))
                }
            }
        }
        .tabViewStyle(.verticalPage)
    }
}

/// Klockans rad, uppe till vänster: litet tågnummer (eller "Rast"), och en varning när uppgifterna är gamla.
/// Ligger stilla som klockslaget när man bläddrar mellan korten.
private struct ClockRow: View {
    var train: String
    var breaks: [Break] = []
    var fetchedAt: Date?
    var error: FetchError?

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let rest = BreakLogic.current(breaks, now: context.date)
            HStack(spacing: 5) {
                Text(rest.map { BreakLogic.label($0, now: context.date) } ?? train)
                    .font(.footnote.weight(.bold).monospacedDigit()).foregroundStyle(.orange)
                    .lineLimit(1)
                    .accessibilityLabel(rest.map { BreakLogic.label($0, now: context.date) } ?? "Tåg \(train)")
                FreshnessLine(fetchedAt: fetchedAt, error: error, compact: true).fixedSize()
            }
            .frame(height: ClockArea.center * 2)   // mitt i nivå med klockslaget
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
        .padding(.leading, 20)    // innanför skärmens rundade hörn
        .padding(.trailing, 72)   // fri från klockslaget
        .ignoresSafeArea()
        .allowsHitTesting(false)
    }
}

/// Dagens tåg i turen, på sida två. Ett tryck visar tåget på huvudsidan.
struct TourListSection: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        if let trains = model.tour?.trains, !trains.isEmpty {
            Section("Turen i dag") {
                ForEach(trains) { leg in
                    Button {
                        if model.follow != nil { model.stopFollowing() }
                        model.selection = leg.id
                        model.page = .tour
                    } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            HStack {
                                Text(leg.train).font(.headline)
                                Spacer()
                                if let s = leg.status { StateDot(status: s) }
                            }
                            Text("\(Display.time(leg.dep)) \(leg.fromName ?? "") → \(leg.toName ?? "")")
                                .font(.footnote).foregroundStyle(.secondary).lineLimit(2)
                            // Vagnsordningen syns alltid här, när Trafikverket har den
                            if let order = leg.carOrder { CarOrderStrip(order: order, height: 16) }
                        }
                    }
                }
            }
        }
    }
}

struct NoTourView: View {
    @Environment(AppModel.self) private var model
    var tours: [String]
    var error: FetchError?
    var fetchedAt: Date?

    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                Image(systemName: "calendar").font(.title2).foregroundStyle(.secondary)
                Text("Ingen tur i dag").font(.headline)
                if !tours.isEmpty {
                    Text("\(tours.joined(separator: ", ")) har inga tåg i turregistret.")
                        .font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
                }
                Button("Följ annat tåg") { model.page = .other }
                    .buttonStyle(.borderedProminent)
                FreshnessLine(fetchedAt: fetchedAt, error: error)
            }
            .padding(.horizontal, 4)
        }
    }
}

/// Ett tåg jag valt att följa. Ersätter turen på huvudsidan tills jag slutar följa det. Samma kort som i turen.
struct FollowedTrainView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        if let s = model.other {
            NavigationLink { DetailView(status: s) } label: {
                NowCard(leg: Leg(train: s.train, date: s.date, status: s))
            }
            .buttonStyle(.plain)
        } else if let e = model.otherError {
            MessageView(icon: "exclamationmark.triangle", title: e.text, text: "Försöker igen var 15:e sekund.")
        } else {
            LoadingView()
        }
    }
}

/// Följt tåg: beräknad ankomst till slutstationen och hur lång tid det är kvar
struct AheadView: View {
    var status: TrainStatus

    var body: some View {
        if let f = Display.finalArrival(status) {
            // "om …" står uppe bredvid rubriken, där det finns plats. Nedersta raden dras in från klockans rundade hörn.
            VStack(alignment: .leading, spacing: 1) {
                HStack(spacing: 4) {
                    // Indraget, så att kronans sidprickar till vänster inte hamnar ovanpå texten
                    Text("Slutstation").font(.caption2).foregroundStyle(.secondary).padding(.leading, 10)
                    Spacer(minLength: 2)
                    if f.eta > Date() {
                        Text("om \(Display.remaining(to: f.eta))").font(.caption2.monospacedDigit()).foregroundStyle(.secondary)
                            .lineLimit(1).minimumScaleFactor(0.7)   // "om 3 h 53 min" får plats på 42 mm
                    }
                }
                HStack(spacing: 4) {
                    Text(f.stop.name).font(.footnote.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7)
                    Spacer(minLength: 2)
                    // Sen = röd, i tid eller före = grön
                    let color: Color = f.delay > 0 ? .red : .green
                    Text(Display.time(f.eta)).font(.footnote.monospacedDigit().weight(.semibold))
                        .foregroundStyle(color)
                    if f.delay != 0 {
                        Text(f.delay > 0 ? "+\(f.delay) min" : "\(f.delay) min").font(.caption2.monospacedDigit().weight(.semibold))
                            .foregroundStyle(color)
                    }
                }
                .padding(.horizontal, 10)
            }
            .padding(.bottom, 10)
            .padding(.top, 4)
            .accessibilityElement(children: .combine)
        }
    }
}
