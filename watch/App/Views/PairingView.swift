import SwiftUI
import WatchKit

// Inte kopplad: koden tas fram på webben (Familj → Apple Watch → Koppla klocka) och skrivs in här.
// Koden gäller 5 minuter och en gång. Klockan får en egen token som bara sparas i Keychain.
struct PairingView: View {
    @Environment(AppModel.self) private var model
    @State private var showPad = false
    @State private var busy = false
    @State private var message: String?

    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                Image(systemName: "applewatch.radiowaves.left.and.right").font(.title2).foregroundStyle(.secondary)
                Text("Koppla klockan").font(.headline)
                Text("Hemappen → Familj → Apple Watch → Koppla klocka. Skriv in koden här.")
                    .font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
                Button { showPad = true } label: {
                    if busy { ProgressView() } else { Label("Ange kod", systemImage: "number") }
                }
                .buttonStyle(.borderedProminent)
                .disabled(busy)
                if let message {
                    Text(message).font(.footnote).foregroundStyle(.orange).multilineTextAlignment(.center)
                }
                Button("Prova demoläget") { model.demo = .running }
                    .font(.footnote)
            }
            .padding(.horizontal, 4)
        }
        .navigationTitle("Min tur")
        .sheet(isPresented: $showPad) {
            NumberPad(placeholder: "Sex siffror") { code in pair(code) }
        }
    }

    private func pair(_ code: String) {
        guard code.count == 6 else { message = "Koden är sex siffror"; return }
        busy = true; message = nil
        Task {
            do {
                try await model.pair(code: code, name: WKInterfaceDevice.current().name)
                WKInterfaceDevice.current().play(.success)
            } catch let e as FetchError {
                message = e == .offline ? "Inget nät. Försök igen." : e.text
                WKInterfaceDevice.current().play(.failure)
            } catch {
                message = "Något gick fel. Försök igen."
            }
            busy = false
        }
    }
}
