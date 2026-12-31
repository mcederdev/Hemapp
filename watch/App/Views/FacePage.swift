import SwiftUI
import WatchKit

// Urtavla: välj hur huvudsidan ser ut. Nås med svep åt höger från Min tur, åt motsatt håll mot Annat tåg.
// En urtavla per skärm, kronan bläddrar. Förhandsvisningen växlar mellan resan, uppehållet och rasten.
struct FacePage: View {
    @Environment(AppModel.self) private var model
    @State private var shown: WatchFace?

    var body: some View {
        TabView(selection: $shown) {
            ForEach(WatchFace.allCases) { face in
                FaceChoice(face: face).tag(Optional(face))
            }
        }
        .tabViewStyle(.verticalPage)
        .navigationTitle("Urtavla")
        .onAppear { shown = model.face }
    }
}

private struct FaceChoice: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var face: WatchFace

    var body: some View {
        let selected = model.face == face
        Button(action: choose) {
            VStack(spacing: 3) {
                FacePreview(face: face)
                    .overlay(RoundedRectangle(cornerRadius: 18).strokeBorder(selected ? Color.orange : Color(white: 0.3), lineWidth: selected ? 3 : 1))
                HStack(spacing: 4) {
                    if selected {
                        Image(systemName: "checkmark.circle.fill").foregroundStyle(.orange)
                            .symbolEffect(.bounce, value: model.face)
                    }
                    Text(face.label).font(.headline)
                }
                Text(selected ? "Vald" : face.note).font(.caption2).foregroundStyle(.secondary)
                    .lineLimit(2).multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(face.label), \(face.note)")
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    /// Väljer urtavlan, bekräftar med ett tick och går tillbaka till Min tur så att man ser resultatet direkt
    private func choose() {
        guard model.face != face else { model.page = .tour; return }
        WKInterfaceDevice.current().play(.click)
        withAnimation(reduceMotion ? nil : .snappy(duration: 0.25)) { model.face = face }
        Task {
            try? await Task.sleep(for: .milliseconds(reduceMotion ? 300 : 650))
            withAnimation(reduceMotion ? nil : .snappy) { model.page = .tour }
        }
    }
}

/// Liten klocka med påhittade tåg. Visar de tre lägena i tur och ordning, tre sekunder var.
struct FacePreview: View {
    var face: WatchFace
    var scale: CGFloat = 0.55
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private static let size = CGSize(width: 190, height: 210)
    private static let names = ["Under resan", "Inför uppehållet", "Rast"]

    var body: some View {
        TimelineView(.periodic(from: .now, by: 3)) { context in
            let i = Int(context.date.timeIntervalSince1970 / 3) % 3
            VStack(spacing: 2) {
                FaceSceneView(face: face, scene: Self.scene(i, now: context.date), now: context.date, showTitle: false)
                    .frame(width: Self.size.width, height: Self.size.height)
                    .scaleEffect(scale)
                    .frame(width: Self.size.width * scale, height: Self.size.height * scale)
                    .id(i)
                    .transition(.opacity)
                Text(Self.names[i]).font(.system(size: 9, weight: .semibold)).foregroundStyle(.secondary)
            }
            .padding(.vertical, 5).padding(.horizontal, 8)
            .background(.black, in: RoundedRectangle(cornerRadius: 18))
            .animation(reduceMotion ? nil : .easeInOut(duration: 0.3), value: i)
            .allowsHitTesting(false)
        }
        .accessibilityHidden(true)
    }

    /// Påhittade lägen: 539 mot Alvesta, uppehåll i Hässleholm, rast före 548
    static func scene(_ i: Int, now: Date) -> FaceScene {
        var s = Demo.status(train: "539", scenario: .running, now: now)
        switch i {
        case 0:
            s.next = s.stops?[1]   // Alvesta, 12 min kvar
            s.next?.arrival = StopTime(planned: now.addingTimeInterval(8 * 60), estimated: now.addingTimeInterval(12 * 60))
            let t = FaceLogic.target(s) ?? FaceLogic.Target(stop: s.next!, time: now.addingTimeInterval(720), planned: nil, isDeparture: false)
            return .trip(s, t)
        case 1:
            var stop = s.stops![0]
            stop.arrival = StopTime(planned: now.addingTimeInterval(-60), actual: now.addingTimeInterval(-30))
            let m = StationMoment(phase: .departing, stop: stop, target: now.addingTimeInterval(4 * 60 + 32),
                                  dwellMinutes: 2, technical: nil, nextName: "Alvesta", nextTime: now.addingTimeInterval(50 * 60))
            return .station(m, s)
        default:
            var next = Demo.status(train: "548", scenario: .running, now: now)
            next.delayMinutes = 0
            let leg = Leg(train: "548", date: "", fromName: "Alvesta", toName: "Malmö C", dep: now.addingTimeInterval(30 * 60), status: next)
            let b = Break(kind: "rast", start: now.addingTimeInterval(-20 * 60), leaveAt: now.addingTimeInterval(22 * 60),
                          next: leg.id, nextTrain: "548", nextDep: now.addingTimeInterval(30 * 60))
            return .rest(b, leg)
        }
    }
}
