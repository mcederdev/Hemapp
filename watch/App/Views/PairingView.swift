import SwiftUI

// Inte kopplad: koden tas fram på webben (Familj → Apple Watch → Koppla klocka) och skrivs in här.
// Själva kopplingen mot servern byggs i steg 2. Demoläget går att prova direkt.
struct PairingView: View {
    @Environment(AppModel.self) private var model
    @State private var code = ""

    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                Image(systemName: "applewatch.radiowaves.left.and.right").font(.title2).foregroundStyle(.secondary)
                Text("Koppla klockan").font(.headline)
                Text("Hemappen → Familj → Apple Watch → Koppla klocka. Skriv koden här.")
                    .font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
                TextField("Sex siffror", text: $code)
                    .multilineTextAlignment(.center)
                    .onChange(of: code) { _, v in
                        let digits = String(v.filter(\.isNumber).prefix(6))
                        if digits != v { code = digits }
                    }
                Button("Koppla") {}
                    .buttonStyle(.borderedProminent)
                    .disabled(true)
                Text("Kopplingen kommer i nästa steg.").font(.caption2).foregroundStyle(.secondary)
                Button("Prova demoläget") { model.demo = .running }
            }
            .padding(.horizontal, 4)
        }
        .navigationTitle("Min tur")
    }
}
