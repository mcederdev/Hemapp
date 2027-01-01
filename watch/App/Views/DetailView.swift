import SwiftUI

// Detaljer: kommande uppehåll med spår, annonserad orsak och möjlig orsak.
struct DetailView: View {
    var leg: Leg? = nil
    var status: TrainStatus? = nil

    private var s: TrainStatus? { status ?? leg?.status }

    var body: some View {
        ScrollViewReader { proxy in
        List {
            if let leg, leg.fromName != nil || leg.toName != nil {
                Section("Min del") {
                    Text("\(leg.fromName ?? "?") → \(leg.toName ?? "?")").font(.footnote)
                    Text("\(Display.time(leg.dep))–\(Display.time(leg.arr))").font(.footnote.monospacedDigit())
                }
            }
            if let s {
                // Uppehållen först: det är dem man trycker för att se. Orsaken kommer under.
                // Passerade uppehåll ovanför, gråa. Sidan öppnar på de kommande; skrolla upp för att se dem.
                if let gone = s.passedStops, !gone.isEmpty {
                    Section("Passerade") {
                        ForEach(gone, id: \.self) { stop in PassedRow(stop: stop) }
                    }
                }
                Section("Kommande uppehåll") {
                    let stops = s.stops ?? []
                    if stops.isEmpty { Text("Inga fler uppehåll").font(.footnote).foregroundStyle(.secondary) }
                    ForEach(stops, id: \.self) { stop in StopRow(stop: stop) }
                }
                if let ahead = s.disruptions, !ahead.isEmpty {
                    Section("Störning på vägen") {
                        ForEach(ahead, id: \.self) { d in DisruptionRow(item: d) }
                    }
                }
                let reasons = s.reasons ?? [], maybe = s.possibleReasons ?? []
                if !reasons.isEmpty || !maybe.isEmpty {
                    Section("Orsak") {
                        ForEach(reasons, id: \.self) { r in
                            Label(r, systemImage: "megaphone").font(.footnote)
                        }
                        ForEach(maybe, id: \.self) { m in
                            VStack(alignment: .leading, spacing: 2) {
                                Text(m.heading).font(.caption2).foregroundStyle(m.own == true ? .orange : .secondary)
                                Text(m.text).font(.footnote)
                                Text([m.placeName ?? m.place, m.at.map { Display.time($0) }].compactMap { $0 }.joined(separator: " · "))
                                    .font(.caption2).foregroundStyle(.secondary)
                            }
                        }
                        if maybe.contains(where: { $0.own != true }) {
                            Text("En möjlig orsak är en händelse på samma plats och ungefär samma tid. Den kan gälla ett annat tåg.")
                                .font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                }
                if s.partlyCanceled == true {
                    Text("En eller flera stationer är inställda").font(.footnote).foregroundStyle(.red)
                }
                Section {
                    if let o = s.origin { LabeledContent("Från", value: o) }
                    if let o = s.owner { LabeledContent("Bolag", value: o) }
                    LabeledContent("Hämtat", value: Display.timeWithSeconds(s.fetchedAt))
                    if let p = s.positionAt { LabeledContent("Position", value: Display.timeWithSeconds(p)) }
                }
                .font(.footnote)
            }
        }
        .navigationTitle(s.map { "Tåg \($0.train)" } ?? "Tåg")
        // Sista passerade uppehållet hamnar under verktygsraden, så att rubriken "Kommande uppehåll" syns hel
        .onAppear { if let last = s?.passedStops?.last { proxy.scrollTo(last, anchor: .top) } }
        }
    }
}

/// En störning som tåget är på väg mot: vad, var, när tåget är där och när den väntas vara över
struct DisruptionRow: View {
    var item: Disruption
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Label(item.title, systemImage: "exclamationmark.triangle.fill")
                .font(.footnote.weight(.semibold)).foregroundStyle(item.major == true ? .orange : .primary)
            Text(item.eta.map { "\(item.place) · du är där \(Display.time($0))" } ?? item.place).font(.caption2)
            if let u = item.until { Text("Väntas klart \(Display.dayTime(u))").font(.caption2).foregroundStyle(.secondary) }
            if let t = item.text { Text(t).font(.caption2).foregroundStyle(.secondary) }
        }
        .accessibilityElement(children: .combine)
    }
}

/// Ett uppehåll tåget redan har lämnat: grått, med verklig tid
struct PassedRow: View {
    var stop: Stop
    var body: some View {
        let t = stop.departure ?? stop.arrival
        let late = Int(((t?.actual ?? t?.planned ?? .now).timeIntervalSince(t?.planned ?? .now) / 60).rounded())
        HStack(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 1) {
                Text(stop.name).font(.footnote.weight(.semibold))
                HStack(spacing: 4) {
                    Text(Display.time(t?.actual ?? t?.planned)).font(.footnote.monospacedDigit())
                    if late != 0 { Text(late > 0 ? "+\(late)" : "\(late)").font(.caption2.monospacedDigit()) }
                }
                if let x = stop.exchangeText { Text(x).font(.caption2) }
            }
            Spacer(minLength: 2)
            if let track = stop.track { Text(track).font(.footnote.weight(.semibold).monospacedDigit()) }
        }
        .foregroundStyle(.secondary)
        .opacity(0.7)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Passerade \(stop.name) \(Display.time(t?.actual ?? t?.planned))")
    }
}

struct StopRow: View {
    var stop: Stop
    var body: some View {
        let time = stop.shownTime
        HStack(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 1) {
                Text(stop.name).font(.footnote.weight(.semibold)).strikethrough(stop.isCanceled)
                TimesView(time: time).font(.footnote)
                if let x = stop.exchangeText { Text(x).font(.caption2).foregroundStyle(.cyan).lineLimit(1).minimumScaleFactor(0.7) }
            }
            Spacer(minLength: 2)
            if let track = stop.track {
                VStack(spacing: 0) {
                    if stop.isTrackChanged { Text("Nytt").font(.system(size: 9, weight: .semibold)) }
                    Text(track).font(.title3.weight(.bold).monospacedDigit())
                    if let side = stop.sideText { SideTag(text: side) }
                }
                .foregroundStyle(stop.isTrackChanged ? .orange : .primary)
                .accessibilityLabel((stop.isTrackChanged ? "Nytt spår \(track)" : "Spår \(track)") + stop.sideLabel)
            }
        }
        .accessibilityElement(children: .combine)
    }
}
