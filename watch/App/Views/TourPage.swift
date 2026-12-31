import SwiftUI

// Min tur: ett tåg per skärm i turens ordning. Pågående tåg väljs automatiskt, kronan bläddrar.
struct TourPage: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        content
            // Ingen rubrik, så att korten får mer plats. Klockslaget syns ändå uppe till höger.
            // Turens lista ligger på sida två (Annat tåg).
            .navigationTitle("")
            .navigationDestination(for: Leg.self) { leg in DetailView(leg: leg) }
            .toolbar {
                // Följt tåg: tåg och slutstation uppe bredvid klockan, där inget scrollar in under
                if model.follow != nil, let s = model.other {
                    ToolbarItem(placement: .topBarLeading) { TrainPill(status: s) }
                } else if model.follow == nil, let leg = selectedLeg {
                    // Turens tåg: numret står på klockans rad, så att kortet börjar högst upp
                    ToolbarItem(placement: .topBarLeading) { TrainPill(train: leg.train) }
                }
            }
    }

    private var selectedLeg: Leg? {
        guard let trains = model.tour?.trains, !trains.isEmpty else { return nil }
        return trains.first { $0.id == model.selection } ?? model.tour?.current.flatMap { trains.indices.contains($0) ? trains[$0] : nil }
    }

    @ViewBuilder private var content: some View {
        if let nr = model.follow {
            FollowedTrainView(number: nr)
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
                            fetchedAt: tour.fetchedAt, error: model.error,
                            breaks: breaks, breakLeg: breaks.contains { $0.next == leg.id } ? leg : nil)
                }
                .buttonStyle(.plain)
                .tag(Optional(leg.id))
            }
        }
        .tabViewStyle(.verticalPage)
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

/// Ett tåg jag valt att följa. Ersätter turen på huvudsidan tills jag slutar följa det.
struct FollowedTrainView: View {
    @Environment(AppModel.self) private var model
    var number: String

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 6) {
                if let s = model.other {
                    NavigationLink { DetailView(status: s) } label: {
                        VStack(alignment: .leading, spacing: 4) {
                            TimelineView(.periodic(from: .now, by: 1)) { context in
                                if let m = StationLogic.moment(s, now: context.date) {
                                    FaceSceneView(face: model.face, scene: .station(m, s), now: context.date, showTitle: false)
                                        .frame(minHeight: model.face == .standard ? nil : 170)
                                } else if model.face != .standard, let t = FaceLogic.target(s) {
                                    FaceSceneView(face: model.face, scene: .trip(s, t), now: context.date, showTitle: false)
                                        .frame(height: 170)
                                } else {
                                    VStack(alignment: .leading, spacing: 4) {
                                        StatusBody(status: s, showTitle: false)
                                        AheadView(status: s)
                                    }
                                }
                            }
                            FreshnessLine(fetchedAt: s.fetchedAt, error: model.otherError)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                } else if let e = model.otherError {
                    MessageView(icon: "exclamationmark.triangle", title: e.text, text: "Försöker igen var 15:e sekund.")
                } else {
                    LoadingView()
                }
            }
            .padding(.horizontal, 2)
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
