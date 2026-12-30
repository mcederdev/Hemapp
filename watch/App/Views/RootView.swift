import SwiftUI

// Tre sidor som man sveper mellan: Urtavla (svep åt höger), Min tur i mitten och Annat tåg (svep åt vänster, med inställningar längst ner).
// Hämtar var 15:e sekund bara när appen är framme, och direkt när handleden lyfts (scenePhase blir active).
struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var phase

    var body: some View {
        @Bindable var model = model
        Group {
            if model.canFetch {
                TabView(selection: $model.page) {
                    NavigationStack { FacePage() }.tag(AppModel.Page.layout)
                    NavigationStack { TourPage() }.tag(AppModel.Page.tour)
                    NavigationStack { OtherTrainPage() }.tag(AppModel.Page.other)
                }
                .tabViewStyle(.page)
            } else {
                NavigationStack { PairingView() }
            }
        }
        .fullScreenCover(item: $model.alert) { info in
            AlertView(info: info) {
                model.alert = nil
                Task { await Push.ack(info.id) }
            }
        }
        .task(id: "\(phase == .active)|\(model.pollKey)") {
            guard phase == .active, model.canFetch else { return }
            while !Task.isCancelled {
                await model.refresh()
                try? await Task.sleep(for: .seconds(15))
            }
        }
    }
}
