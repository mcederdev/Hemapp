# Min tur – Apple Watch

Fristående klockapp (bara klocka, ingen iPhone-app). Visar tågen i din tur i dag i realtid, eller valfritt tågnummer.
Allt räknas på servern (`supabase/functions/min-tur`). Klockan visar bara svaret.

## Det här behöver du
- En Mac med Xcode 15 eller senare (watchOS 10 SDK)
- Ditt Apple-utvecklarkonto (betalt) för att installera på klockan

## Öppna projektet
Dubbelklicka på `watch/MinTur.xcodeproj`, eller i Terminal:
```sh
open watch/MinTur.xcodeproj
```
Projektet är incheckat. Mapparna `App/`, `Shared/` och `Tests/` är synkade med Xcode, så nya filer i dem kommer med automatiskt.

## Välj team (signering)
Projektet använder automatisk signering med ditt team (3RCV5VJ8HP), samma som Otonagi och Comet Road.
Vill du byta team: välj projektet **MinTur** → target **MinTur** → *Signing & Capabilities*, och gör samma sak för **MinTurTests**.

Bundle-id är `se.mcederdev.mintur`.

## Köra i simulatorn
1. Välj schemat **MinTur** och en klocksimulator, t.ex. *Apple Watch Series 10 (46mm)*.
2. Tryck ▶︎ (⌘R).
3. Appen startar på "Koppla klockan". Tryck **Prova demoläget**. Svep åt vänster till **Annat tåg** och välj läge under Inställningar → Demoläge.

Testerna körs med ⌘U, eller i Terminal:
```sh
xcodebuild test -project MinTur.xcodeproj -scheme MinTur -destination 'platform=watchOS Simulator,name=Apple Watch Series 10 (46mm)'
```

## Installera på din klocka
1. Klockan ska vara parkopplad med din iPhone, och iPhonen ansluten till Macen (sladd eller samma wifi).
2. Slå på utvecklarläget på klockan: *Inställningar → Integritet och säkerhet → Utvecklarläge*. Klockan startar om.
3. Välj din klocka som mål i Xcode och tryck ▶︎. Första gången kan det ta några minuter.

## Koppla klockan
1. Logga in i Hemappen på webben → **Familj → Apple Watch → Koppla klocka**. Du får en sexsiffrig kod som gäller i 5 minuter.
2. Tryck **Ange kod** i klockappen och skriv koden. Klockan får en egen token som sparas i klockans Keychain. Den kan bara läsa tåguppgifter och din tur.
3. På webben ser du kopplade klockor och kan ta bort dem. En borttagen klocka visar kopplingen igen.
4. Under Inställningar på klockan finns **Koppla från klockan**.

## Skärmar
- **Min tur**: ett tåg per skärm i turens ordning. Det pågående tåget väljs automatiskt, och kronan bläddrar. Tågnumret står litet på klockans rad uppe till vänster (under rasten står det "Rast"), och där syns också varningen när uppgifterna är gamla. Korten börjar direkt under klockslaget. Hela turen finns under Annat tåg.
- **Nu**: tågnummer och slutstation, var tåget är, försening, nästa uppehåll med tid och stort spårnummer. Ändrat spår visas i orange med texten "Nytt spår".
- **Detaljer** (tryck på tåget): kommande uppehåll med spår, annonserad orsak och möjlig orsak.
- **Urtavla** (svep åt höger, åt motsatt håll mot Annat tåg): välj hur Min tur ser ut. *Ordinarie* (som förut), *Instrument* (mätare där tända streck är minuterna kvar, fasta platser för spår, sida och försening, dörrsidan som ett block inför uppehållet) eller *Avskalad* (en stor siffra och högst två rader, ljuslinje på dörrsidan). Kronan bläddrar, tryck för att välja. Sista 30 sekunderna före avgång är den vita rutan i alla tre.
- **Annat tåg** (svep åt vänster): ange tågnummer med sifferknappar eller välj ett av de senaste. Det följda tåget ersätter turen på huvudsidan tills du trycker *Tillbaka till min tur*. Här finns också inställningarna.
- **Påminnelse**: 6 minuter före varje kommande ankomst (beräknad tid) kommer en notis med station, tid och spår. Den läggs om vid varje hämtning. Stängs av under Inställningar.

## Uppdatering
- Var 15:e sekund när appen är framme, annars inget. Hämtar direkt när du lyfter handleden.
- Senaste svaret sparas och visas direkt, med klockslag. Efter 2 minuter markeras det i orange som gammalt.

## Konfiguration
Serveradressen ligger i `Config/Server.xcconfig`. Där finns inga nycklar. Trafikverkets nyckel finns bara på servern.

## Mappar
- `App/` – appen (SwiftUI-vyer och tillstånd)
- `Shared/` – modeller, tidslogik, demodata, lagring (delas med widgeten i steg 4)
- `Tests/` – enhetstester

## Push från servern (del 3)

Servern (min-tur, action `push_tick`) körs varje minut av pg_cron för klockor som har skickat en push-adress. Den skickar:

- **Före varje uppehåll**: 5,5–6,5 min före ankomst, räknat från den senaste platsen tåget passerade. Har appen hämtat tåget under kvarten innan lägger klockan notisen själv (6 min före, fungerar utan nät) och säger till servern, som då inte skickar den. Så blir det aldrig två.
- **Nytt spår** vid ett uppehåll som är kvar.
- **Försening** som har ökat med minst 3 minuter.

För turens tåg gäller bara din del (påstigning till avstigning). Ett tåg du följer manuellt bevakas i högst 12 timmar.
När servern har levererat en push till klockan lägger klockan inga egna påminnelser, så att de inte kommer dubbelt.

Det här krävs:
1. En APNs-nyckel (.p8) från developer.apple.com → Certificates, Identifiers & Profiles → Keys → + → Apple Push Notifications service.
2. I Supabase → Edge Functions → Secrets: `APNS_KEY` (hela innehållet i .p8-filen), `APNS_KEY_ID` (Key ID) och `APNS_TEAM_ID` (3RCV5VJ8HP).
3. Push Notifications på app-id:t. `MinTur.entitlements` har `aps-environment`, och automatisk signering i Xcode lägger till det.

Byggd från Xcode använder klockan Apples testmiljö (sandbox). Push fungerar inte i simulatorn.
