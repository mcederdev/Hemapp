import SwiftUI

// Annat tåg: följ valfritt tågnummer (tidigare nummer sparas inte). Sedan turens tåg och inställningar längst ner.
struct OtherTrainPage: View {
    @Environment(AppModel.self) private var model
    @State private var showPad = false

    var body: some View {
        List {
            if let nr = model.follow {
                Section {
                    // Samma ruta som för turens tåg, med hela sträckan. Ett tryck visar tåget på huvudsidan.
                    Button { model.page = .tour } label: {
                        let s = model.other
                        TrainBox(train: nr, status: s, time: s?.startsAt, from: s?.origin, to: s?.destination,
                                 order: s?.carOrder, length: s?.length)
                    }
                    Label("Följer \(nr) på huvudsidan", systemImage: "eye").font(.footnote)
                    Button { model.stopFollowing() } label: {
                        Label("Tillbaka till min tur", systemImage: "arrow.uturn.backward")
                    }
                }
            }
            Section("Följ tåg") {
                Button { showPad = true } label: { Label("Ange tågnummer", systemImage: "number") }
            }
            TourListSection()
            SettingsSection()
        }
        .navigationTitle("Annat tåg")
        .sheet(isPresented: $showPad) {
            NumberPad { model.followTrain($0) }
        }
    }
}

struct SettingsSection: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        @Bindable var model = model
        Section("Inställningar") {
            Toggle(isOn: $model.stopAlerts) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Påminn 5 min före uppehåll")
                    if model.stopAlerts {
                        Text(model.serverPush ? "Från servern, också nytt spår och ökad försening" : "Från klockan, efter senaste hämtningen")
                            .font(.caption2).foregroundStyle(.secondary)
                    }
                }
            }
            Picker("Demoläge", selection: $model.demo) {
                Text("Av").tag(DemoScenario?.none)
                ForEach(DemoScenario.allCases) { s in Text(s.label).tag(DemoScenario?.some(s)) }
            }
            Text(model.demo == nil ? "Riktiga tåg från Trafikverket" : "Påhittade tåg, inget hämtas")
                .font(.caption2).foregroundStyle(.secondary)
            if model.isPaired {
                Button("Koppla från klockan", role: .destructive) { model.unpair() }
            }
        }
    }
}
