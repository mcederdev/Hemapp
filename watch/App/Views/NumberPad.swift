import SwiftUI

// Sifferknappsats för tågnummer: bara siffror, stora knappar (Fitts), högst 6 siffror.
struct NumberPad: View {
    var placeholder = "Tågnummer"
    var maxDigits = 6
    var done: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var digits = ""

    private let rows = [["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"], ["⌫", "0", "OK"]]

    var body: some View {
        VStack(spacing: 4) {
            Text(digits.isEmpty ? placeholder : digits)
                .font(digits.isEmpty ? .footnote : .title3.monospacedDigit().weight(.semibold))
                .foregroundStyle(digits.isEmpty ? .secondary : .primary)
                .frame(maxWidth: .infinity, minHeight: 22)
                .accessibilityLabel(digits.isEmpty ? "Inget tågnummer än" : "Tåg \(digits)")
            ForEach(rows, id: \.self) { row in
                HStack(spacing: 4) {
                    ForEach(row, id: \.self) { key in button(key) }
                }
            }
        }
        .padding(.horizontal, 2)
    }

    @ViewBuilder private func button(_ key: String) -> some View {
        Button {
            switch key {
            case "⌫": if !digits.isEmpty { digits.removeLast() }
            case "OK": done(digits); dismiss()
            default: if digits.count < maxDigits { digits.append(key) }
            }
        } label: {
            Group {
                if key == "⌫" { Image(systemName: "delete.left") }
                else { Text(key) }
            }
            .font(.body.weight(.semibold))
            .foregroundStyle(key == "OK" ? .green : .primary)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            // Egen bakgrund i stället för .bordered: de inbyggda knapparna har en minsta höjd som gjorde
            // att nedersta raden (radera, 0, OK) hamnade under kanten och krävde skrollning
            .background(key == "OK" ? AnyShapeStyle(Color.green.opacity(0.25)) : AnyShapeStyle(.quaternary),
                        in: RoundedRectangle(cornerRadius: 10))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(key == "OK" && digits.isEmpty)
        .opacity(key == "OK" && digits.isEmpty ? 0.4 : 1)
        .accessibilityLabel(key == "⌫" ? "Radera" : key == "OK" ? "Klar" : key)
    }
}
