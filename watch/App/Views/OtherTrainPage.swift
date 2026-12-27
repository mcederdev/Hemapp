import SwiftUI

// Annat tåg: följ valfritt tågnummer. Senaste valen ligger kvar. Inställningar längst ner.
struct OtherTrainPage: View {
    @Environment(AppModel.self) private var model
    @State private var input = ""

    var body: some View {
        List {
            if let nr = model.follow {
                Section {
                    if let s = model.other {
                        NavigationLink { DetailView(status: s) } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                StatusBody(status: s)
                                FreshnessLine(fetchedAt: s.fetchedAt, error: model.otherError)
                            }
                        }
                    } else if let e = model.otherError {
                        Text(e.text).font(.footnote).foregroundStyle(.orange)
                    } else {
                        LoadingView()
                    }
                    Button("Sluta följa \(nr)", role: .destructive) { model.stopFollowing() }
                }
            }
            Section("Följ tåg") {
                TextField("Tågnummer", text: $input)
                    .onSubmit(choose)
                    .onChange(of: input) { _, v in
                        let digits = String(v.filter(\.isNumber).prefix(6))
                        if digits != v { input = digits }
                    }
                Button("Följ", action: choose).disabled(input.isEmpty)
                ForEach(model.recents.filter { $0 != model.follow }, id: \.self) { nr in
                    Button { model.followTrain(nr) } label: { Label(nr, systemImage: "clock.arrow.circlepath") }
                }
            }
            SettingsSection()
        }
        .navigationTitle("Annat tåg")
    }

    private func choose() {
        model.followTrain(input)
        input = ""
    }
}

struct SettingsSection: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        @Bindable var model = model
        Section("Inställningar") {
            Picker("Demoläge", selection: $model.demo) {
                Text("Av").tag(DemoScenario?.none)
                ForEach(DemoScenario.allCases) { s in Text(s.label).tag(DemoScenario?.some(s)) }
            }
            Text(model.demo == nil ? "Riktiga tåg från Trafikverket" : "Påhittade tåg, inget hämtas")
                .font(.caption2).foregroundStyle(.secondary)
        }
    }
}
