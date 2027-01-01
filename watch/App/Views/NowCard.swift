import SwiftUI

// Nu: tågnummer och slutstation, var tåget är, försening, nästa uppehåll med tid och stort spårnummer.
// Ska gå att läsa på en sekund: få rader, stor text, spårändring i orange med "Nytt spår".
struct NowCard: View {
    @Environment(AppModel.self) private var model
    var leg: Leg
    var index = 0
    var count = 1
    var tourDone = false
    var fetchedAt: Date?
    var error: FetchError?
    var breaks: [Break] = []     // raster som visas i det här kortet
    var breakLeg: Leg?           // nästa tåg efter rasten

    var body: some View {
        // Byter mellan rast, station och vanligt kort av sig själv, också mellan hämtningarna
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let now = context.date
            let face = model.face
            if let rest = BreakLogic.current(breaks, now: now) {
                frame { FaceSceneView(face: face, scene: .rest(rest, breakLeg), now: now) }
            } else if leg.done != true, let s = leg.status, let m = StationLogic.moment(s, from: leg.fromSig, until: leg.toSig, now: now) {
                frame { FaceSceneView(face: face, scene: .station(m, s), now: now) }
            } else if face != .standard, leg.done != true, !(tourDone && index == count - 1),
                      let s = leg.status, let t = FaceLogic.target(s) {
                // Instrument och Avskalad under resan. Utan nästa uppehåll (framme, inställt) visas det ordinarie kortet.
                frame { FaceSceneView(face: face, scene: .trip(s, t), now: now) }
            } else {
                frame { card }
            }
        }
    }

    private var card: some View {
        VStack(alignment: .leading, spacing: 4) {
            if tourDone && index == count - 1 {
                Label("Turen är klar", systemImage: "checkmark.circle.fill")
                    .font(.footnote.weight(.semibold)).foregroundStyle(.green)
            }
            if let s = leg.status {
                StatusBody(status: s)
                // Tågets slutstation med beräknad ankomst, samma rad som för ett följt tåg
                AheadView(status: s)
            } else {
                Text(leg.train).font(.title3.weight(.bold))
                Text("Hittades inte hos Trafikverket").font(.footnote).foregroundStyle(.orange)
                Text("\(Display.time(leg.dep)) \(leg.fromName ?? "") → \(leg.toName ?? "")")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
        }
    }

    private func frame(@ViewBuilder _ content: () -> some View) -> some View {
        content()
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        // Gamla uppgifter / inget nät: uppe till höger på raden med tågnumret, där det är tomt.
        // Längst ner krockar raden med sidprickarna och klockans rundade hörn.
        .overlay(alignment: .topTrailing) {
            FreshnessLine(fetchedAt: leg.status?.fetchedAt ?? fetchedAt, error: error, compact: true)
                .fixedSize()
                .padding(.top, 6)
                .padding(.trailing, 12)   // fri från kronans sidprickar
        }
        .padding(.horizontal, 2)
        .contentShape(Rectangle())
    }
}

/// Själva tåget, används både i turen och för ett annat tåg
struct StatusBody: View {
    var status: TrainStatus
    var showTitle = true      // av när raden står uppe bredvid klockan (följt tåg)
    @Environment(\.isLuminanceReduced) private var dimmed

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            // Tåg och slutstation på en rad, liten och markerad (rubriken ovanför upprepar inte tågnumret)
            if showTitle { TrainPill(status: status) }
            Text(Display.headline(status))
                .font(.footnote).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.8)
            let countdown = Display.countdown(status)
            // Med nedräkning säger den redan att tåget är i tid, så raden med "I tid" behövs inte (kortet får plats)
            if countdown == nil { HStack(spacing: 6) {
                DelayBadge(minutes: status.delayMinutes, state: status.state)
                // En störning längre fram tar farthens plats, så att kortet inte blir högre. Allt om den står i detaljerna.
                if let w = Display.warning(status) {
                    Label(w.place, systemImage: "exclamationmark.triangle.fill")
                        .labelStyle(.titleAndIcon)
                        .font(.footnote.weight(.semibold)).foregroundStyle(.orange).lineLimit(1).minimumScaleFactor(0.6)
                        .accessibilityLabel("Störning längre fram: \(w.title), \(w.place)")
                } else if let speed = Display.speed(status), !dimmed {
                    Text(speed).font(.footnote.monospacedDigit()).foregroundStyle(.secondary)
                }
            } }
            if let c = countdown {
                CountdownView(countdown: c)
            }
            if let p = Display.primary(status) {
                PrimaryBox(primary: p)
            } else if status.state == .canceled {
                Text("Inställt").font(.title2.weight(.bold)).foregroundStyle(.red)
                if let r = status.reasons?.first(where: { !$0.lowercased().hasPrefix("inställ") }) {
                    Text(r).font(.footnote)
                }
            } else if status.state == .arrived, let at = status.place?.at {
                Text("Kom \(Display.time(at))").font(.title3.weight(.semibold))
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// Nästa uppehåll (eller avgången): station, tid och stort spår
struct PrimaryBox: View {
    var primary: Display.Primary
    @ScaledMetric(relativeTo: .largeTitle) private var trackSize: CGFloat = 34

    var body: some View {
        HStack(alignment: .top, spacing: 4) {
            VStack(alignment: .leading, spacing: 1) {
                Text(primary.title).font(.caption2).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.8)
                Text(primary.stop.name).font(.title3.weight(.semibold)).lineLimit(2).minimumScaleFactor(0.7)
                TimesView(time: primary.time, small: true)
                if let x = primary.stop.exchangeText { Text(x).font(.caption2).foregroundStyle(.cyan).lineLimit(1).minimumScaleFactor(0.7) }
                if let w = primary.stop.shortPlatformText { ShortPlatformTag(text: w) }
                else if let u = primary.stop.platformUnknownText {
                    Text(u).font(.caption2).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.7)
                }
            }
            .layoutPriority(1)   // station och tider går före spårrubriken på små klockor
            Spacer(minLength: 2)
            if let track = primary.stop.track {
                VStack(spacing: -2) {
                    Text(primary.stop.isTrackChanged ? "Nytt spår" : "Spår").font(.caption2.weight(.semibold))
                        .lineLimit(1).minimumScaleFactor(0.6)
                    Text(track)
                        .font(.system(size: trackSize, weight: .bold, design: .rounded))
                        .minimumScaleFactor(0.5).lineLimit(1)
                        .contentTransition(.numericText())
                    if let side = primary.stop.sideText { SideTag(text: side) }
                }
                .foregroundStyle(primary.stop.isTrackChanged ? .orange : .primary)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel((primary.stop.isTrackChanged ? "Nytt spår \(track)" : "Spår \(track)") + primary.stop.sideLabel)
            }
        }
        .padding(.horizontal, 8).padding(.vertical, 5)
        .background(.quaternary, in: RoundedRectangle(cornerRadius: 12))
    }
}

/// Varning: tåget är längre än plattformen. Orange med triangel, inte bara färg.
struct ShortPlatformTag: View {
    var text: String
    var body: some View {
        Label(text, systemImage: "exclamationmark.triangle.fill")
            .font(.caption2.weight(.semibold)).foregroundStyle(.orange)
            .lineLimit(1).minimumScaleFactor(0.6)
    }
}

/// Avstigningssida i färdriktningen, under spårnumret
struct SideTag: View {
    var text: String
    var body: some View {
        Text(text).font(.footnote.weight(.bold)).foregroundStyle(.cyan)
            .lineLimit(1).minimumScaleFactor(0.7).padding(.top, 2)
    }
}

/// Tidtabellstid, överstruken och med beräknad tid i orange när tåget är sent
struct TimesView: View {
    var time: StopTime?
    var small = false
    var body: some View {
        let late = Display.isLate(time)
        HStack(spacing: 5) {
            Text(Display.time(time?.planned))
                .strikethrough(late)
                .foregroundStyle(late ? .secondary : .primary)
            if late {
                Text(Display.time(time?.estimated ?? time?.actual)).foregroundStyle(.red)
            }
        }
        .font((small ? Font.callout : .body).monospacedDigit().weight(.semibold))
        .lineLimit(1).minimumScaleFactor(0.8)   // båda tiderna ska alltid synas hela
        .accessibilityLabel(late ? "Tidtabell \(Display.time(time?.planned)), beräknad \(Display.time(time?.estimated ?? time?.actual))" : "Klockan \(Display.time(time?.planned))")
    }
}

/// Nedräkning till annonserad avgång, stor och grön. Teknisk tid under om den är senare.
struct CountdownView: View {
    var countdown: Display.Countdown

    var body: some View {
        // En rad: "Avgår om" och nedräkningen. Den annonserade tiden står redan i rutan under.
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text("Avgår om").font(.caption2).foregroundStyle(.secondary)
                // Räknar ner av sig själv, också med skärmen nere (då en gång i minuten)
                Text(timerInterval: Date()...max(Date(), countdown.advertised), countsDown: true)
                    .font(.system(size: 30, weight: .bold, design: .rounded)).monospacedDigit()
                    .foregroundStyle(.green).lineLimit(1).minimumScaleFactor(0.6)
            }
            if let t = countdown.technical {
                Text("Teknisk \(Display.time(t))").font(.caption2.weight(.semibold)).foregroundStyle(.orange)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// Tåg och slutstation på en rad, liten och markerad
struct TrainPill: View {
    var status: TrainStatus

    var body: some View {
        // Bara tågnumret: slutstationen tog för mycket plats bredvid klockslaget
        Text(status.train)
            .font(.headline.weight(.bold).monospacedDigit()).foregroundStyle(.black)
            .lineLimit(1).minimumScaleFactor(0.7)
            .padding(.horizontal, 9).padding(.vertical, 2)
            .background(Capsule().fill(.orange))
    }
}
