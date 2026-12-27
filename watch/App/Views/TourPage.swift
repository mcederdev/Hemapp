import SwiftUI

// Min tur: ett tåg per skärm i turens ordning. Pågående tåg väljs automatiskt, kronan bläddrar.
struct TourPage: View {
    @Environment(AppModel.self) private var model
    @State private var showList = false

    var body: some View {
        @Bindable var model = model
        content
            // Följer jag ett tåg står tågnumret redan i kortet, så rubriken blir tom (eller bara "Demo")
            .navigationTitle(model.follow == nil ? "Min tur" + (model.demo != nil ? " · demo" : "") : "")
            .navigationDestination(for: Leg.self) { leg in DetailView(leg: leg) }
            .toolbar {
                // Följt tåg: tåg och slutstation uppe bredvid klockan, där inget scrollar in under
                if model.follow != nil, let s = model.other {
                    ToolbarItem(placement: .topBarLeading) { TrainPill(status: s) }
                }
                if model.follow == nil, let tour = model.tour, tour.trains.count > 1 {
                    ToolbarItem(placement: .topBarLeading) {
                        Button { showList = true } label: { Image(systemName: "list.bullet") }
                            .accessibilityLabel("Hela turen")
                    }
                }
            }
            .sheet(isPresented: $showList) {
                TourListView { id in model.selection = id; showList = false }
            }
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
                    NowCard(leg: leg, index: i, count: tour.trains.count, tourDone: tour.state == .done,
                            fetchedAt: tour.fetchedAt, error: model.error)
                }
                .buttonStyle(.plain)
                .tag(Optional(leg.id))
            }
        }
        .tabViewStyle(.verticalPage)
    }
}

/// Lista över dagens tåg, för att hoppa direkt till ett
struct TourListView: View {
    @Environment(AppModel.self) private var model
    var pick: (String) -> Void

    var body: some View {
        List(model.tour?.trains ?? []) { leg in
            Button { pick(leg.id) } label: {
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
        .navigationTitle("Turen")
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
                            StatusBody(status: s, showTitle: false)
                            AheadView(status: s)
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

/// Följt tåg: uppehållen efter nästa och ankomsten till slutstationen
struct AheadView: View {
    var status: TrainStatus

    var body: some View {
        let a = Display.ahead(status)
        if !a.later.isEmpty || a.final != nil {
            VStack(alignment: .leading, spacing: 3) {
                if !a.later.isEmpty {
                    Text("Sedan").font(.caption2).foregroundStyle(.secondary)
                    ForEach(a.later, id: \.signature) { StopRow(stop: $0) }
                }
                if let f = a.final {
                    Text("Slutstation").font(.caption2).foregroundStyle(.secondary).padding(.top, a.later.isEmpty ? 0 : 3)
                    StopRow(stop: f, bold: true)
                    if let at = f.arrival?.best, at > Date() {
                        Text("om \(Display.remaining(to: at))").font(.caption2).foregroundStyle(.secondary)
                    }
                }
            }
            .padding(.top, 4)
            .accessibilityElement(children: .combine)
        }
    }
}

/// En rad: station, tid (orange om sen) och spår
struct StopRow: View {
    var stop: Stop
    var bold = false

    var body: some View {
        let late = Display.isLate(stop.arrival)
        HStack(spacing: 4) {
            Text(stop.name).font(bold ? .footnote.weight(.semibold) : .footnote).lineLimit(1).minimumScaleFactor(0.7)
            Spacer(minLength: 2)
            Text(Display.time(late ? (stop.arrival?.estimated ?? stop.arrival?.planned) : stop.arrival?.planned))
                .font(.footnote.monospacedDigit()).foregroundStyle(late ? .orange : .primary)
            if let t = stop.track {
                Text(t).font(.footnote.weight(.semibold).monospacedDigit())
                    .foregroundStyle(stop.isTrackChanged ? .orange : .secondary)
                    .frame(minWidth: 18, alignment: .trailing)
            }
        }
    }
}
