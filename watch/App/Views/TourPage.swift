import SwiftUI

// Min tur: ett tåg per skärm i turens ordning. Pågående tåg väljs automatiskt, kronan bläddrar.
struct TourPage: View {
    @Environment(AppModel.self) private var model
    @State private var showList = false

    var body: some View {
        @Bindable var model = model
        content
            .navigationTitle("Min tur")
            .navigationDestination(for: Leg.self) { leg in DetailView(leg: leg) }
            .toolbar {
                if let tour = model.tour, tour.trains.count > 1 {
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
        if let tour = model.tour {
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
        return ScrollView(.vertical) {
            LazyVStack(spacing: 0) {
                ForEach(Array(tour.trains.enumerated()), id: \.element.id) { i, leg in
                    NavigationLink(value: leg) {
                        NowCard(leg: leg, index: i, count: tour.trains.count, tourDone: tour.state == .done,
                                fetchedAt: tour.fetchedAt, error: model.error)
                    }
                    .buttonStyle(.plain)
                    .containerRelativeFrame(.vertical)
                    .clipped()   // ett högt kort får aldrig lägga sig över nästa
                    .id(leg.id)
                }
            }
            .scrollTargetLayout()
        }
        .scrollTargetBehavior(.paging)
        .scrollPosition(id: $model.selection)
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
