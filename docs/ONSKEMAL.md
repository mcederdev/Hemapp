# Önskemål – Hemappen

Alla önskemål som Magnus har bett om, och hur långt de har kommit. Listan uppdateras varje gång något byggs, mergas eller ändras.

Samma lista finns överst i dokumentet [Hemappen – önskemål och förbättringsidéer](https://claude.ai/artifact/HD2vtyY5PeqVHSoAAcPiC9), som också har förbättringsidéerna 1–71 och genomgångarna 22 och 25 december med förslag 72–139. Båda uppdateras samtidigt.

Senast uppdaterad: 2026-12-25 (107–139 och de valda av 84–106 är mergade. Förenklingarna 140–143 är mergade. 144, egen sida Hälsa, väntar på test och merge).

**Status:** ✅ klart · 🟡 delvis eller väntar på någon · ⏳ pågår · ⬜ inte byggt (väntar på besked) · ⏸️ pausat

---

## Pågår och väntar på besked

| Status | Önskemål | Kommentar |
|---|---|---|
| 🟡 | VAB döljer lämna/hämta den dagen | PR öppen, väntar på att Magnus testar och mergar |
| ⏳ | Köksskärmen: ändra storlek och ordning på blocken (dra ut, flytta, innehållet anpassas) | Byggs i en egen tråd (förslag 71 i dokumentet) |
| 🟡 | Ta bort gamla medicinfält i databasen (`medicine_doses`, `dose_morning`, `dose_evening`) | Godkänt 2026-11-05, men SQL:en måste köras av Magnus i Supabase och har inte körts |
| 🟡 | Se Juhanis skolschema även andra hemmets veckor | Ingen kodändring behövs. Andra hemmet (eller Magnus) lägger in "Skola" på Juhani för sina veckor |
| 🟡 | Egen medicin per hem | Byggt. Andra hemmet behöver trycka "Lägg till hos oss" |
| ⬜ | Förbättringsförslag 42–71 i dokumentet | 49, 50, 63, 67 och småfel 60, 64 är klara. 58 bortvald. Resten väntar på att Magnus väljer |
| ✅ | Rätta felen 72–83: ändra händelser, nattpass, sommartid i notiserna, gästkoden, Vite, nekade ändringar, swish efter ny räkning, ändra räkningar, passerade hämtningar, glömt lösenord, export, bredd | Byggt 2026-12-23. Databasändring 046 och notisfunktionen är på plats (2026-12-25). Mergat 2026-12-25 i PR 22 |
| ✅ | Alla 33 punkter från genomgången 25 december (107–139): nya OB-belopp från maj 2026, bilens fördelning och Swish per månad, import med förhandsvisning och schemakoll, "Den och framtida" i kalendern, skafferikoll, lönebeskedskoll, VAB-mätare, abonnemang i räkningarna, notiser som inte tappas m.m. | Byggt 2026-12-25. Mergat 2026-12-25 i PR 31 |
| ✅ | Övertid automatiskt från tågdata: ladda upp SJ:s turregister varje månad, passen kopplas till turen (tåg, betald rast, kvartstid, obetalt), verkliga tider och förseningsorsak (bara SJ) hämtas från Trafikverket och förseningar blir övertidsförslag | Byggt 2026-12-26 med december 2026 som test (alla 169 turer stämmer). Databasändring 050 och 051 och serverfunktionen train-times är på plats. Mergat 2026-12-26 i PR 33 |
| ✅ | Reglage i Övertid som döljer övertid under 6 min (1–5 min). Den sparas och räknas ändå, summan visas med och utan, och alla förseningar finns kvar för framtida statistik (förseningar upp till 15 min) | Byggt 2026-12-26. Mergat 2026-12-26 i PR 35 |
| 🟡 | Försening in i kvartstid ger övertid för ¾ av minuterna (kvartstiden är redan betald med ¼), och timmarna avrundas till två decimaler som på lönespecen (facit 8 mars 2026: 70 min = 0,88 h = 518,71 kr). Gäller Hemappen och kollegornas sida | Byggt 2026-12-26. Databasändring 052 (kvarts_min) väntar på Magnus kör, sedan test och merge |
| ✅ | Förenkla appen utan att tappa funktioner (140–143): 18 sidor blir 10 (Barnet, Hälsa och Pengar & bil samlar sidor som flikar, Lämna och hämta och Påminnelser blir flikar i Kalendern, Statistik i Familj), inställningarna blir korta rader som fälls ut, Handla får två flikar (Lista och Hemma), Idag döljer tomma rutor | Byggt 2026-12-25. Mergat 2026-12-26 i PR 32 |
| ✅ | 144. Medicin gäller hela familjen: egen sida Hälsa under Mer med Medicin och VAB & sjukdagar. Barnet har kvar Stjärnor och Om barnet | Byggt 2026-12-26. Mergat 2026-12-26 i PR 34 |
| 🟡 | 145. Designbuggar (video och bild 2026-12-26): rutor som Ny räkning hamnade bakom tangentbordet på iPhone, knappen Veckomeny stack ut ur Middag ikväll, ingen luft under månadsväljaren i Ekonomi, "5 ml" och "inte tagen än" bröts mitt i på Medicin idag, långa förslag stack ut på smala telefoner | Byggt 2026-12-26. Väntar på att Magnus testar och mergar |
| 🟡 | Byt tur i kalendern: öppna jobbpasset, tryck Byt tur och skriv turnumret (t.ex. 544, stora eller små bokstäver), tiderna hämtas ur månadens turförteckning. En senare .ics-import lägger inte tillbaka den gamla turens tider så länge man väljer Behåll våra namn | Byggt 2027-01-01. Ingen databasändring. Väntar på att Magnus testar och mergar |
| ⬜ | Glömt lösenord: egen avsändare för mejlen | Knappen finns, men Supabase inbyggda mejl går bara till projektets egna adresser. Hör ihop med Brevo nedan |
| ✅ | Valda förslag från 84–106 (alla utom 90, 91 och 103) plus infobank om barnet och Ångra i stället för "Är du säker?": nu och härnäst på Idag, skrivrutan framme på Handla, söndagsgenomgång, fast vecka för lämna och hämta, börja om med gamla sysslor, notiser per person, sammanfattning före bytet, händelser över flera dagar, sök i allt, automatiska tester, säkerhetskopia varje vecka, "Ny version finns". PR 9 (köksskärmens layout) och PR 14 (varning för gammal delningskod) ingår | Byggt 2026-12-25. Databasändring 045 och 049 och nya notisfunktionen är på plats. Mergat 2026-12-25 i PR 31 |
| ⬜ | Knapp "Visa på TV" med AirPlay-steg | Erbjuden. Riktig AirPlay-knapp går inte från en webbapp |
| ⬜ | Lämna/hämta i morgonnotisen ("Du hämtar Juhani 14:00") | Erbjuden, inget svar |
| ⬜ | Export av databasen till Home-app-mappen (backup) | Erbjuden. Supabase gratisplan har inga backuper |
| ⬜ | Kvitto: fota kvittot för priser och varor, utan dubbletter mot det som redan bockats av | Plan B. Kan göras gratis med textigenkänning i telefonen eller iPhonens Live Text. Väntar på besked |
| 🟡 | Definiera vilka varor som är skafferivaror (pasta, ris, gryn, alla sorters mjöl, konserver, baljväxter, nötter, frön, torkad frukt, oljor, såser, sirap, kokos, kaffe, te) | Byggt 2026-11-20 i PR #17, väntar på att Magnus testar och mergar. Listan syns i appen under Skafferi → "Vad räknas som skafferivaror?" |
| ⬜ | Mat: standardportioner efter vårdnadsveckor, kopiera förra veckans meny, dra av lagat från skafferiet | Idéer från mat-ombyggnaden |
| 🟡 | Följa de 10 UI/UX-principerna (bekräfta med puls, väx på plats, ikoner med oskärpa, gummiband, maskavtäckning, dämpad bakgrund, snabba vanliga saker, stora träffytor, korta menyer, svar under 400 ms) | Byggt 2026-12-02, PR öppen, väntar på att Magnus testar och mergar. Gäller som standard för allt nytt. Respekterar Reducera rörelse |
| ⏸️ | Byta namn på appen | Pausat tills Magnus säger till |
| ⏸️ | Egen mailtjänst (Brevo), e-postverifiering och skydd mot läckta lösenord | Påminn om appen ska användas av fler än familjerna och några testfamiljer |

---

## Klart

### Grund
- ✅ Hushåll, inloggning för föräldrar, barnet är medlem utan konto
- ✅ Delad inköpslista med live-synk
- ✅ Sysslor: egna + lista med vanliga sysslor
- ✅ Kalender med import av .ics-filer (ingen Google/iCloud-synk, enligt önskemål)
- ✅ Middagstips: vanliga rätter + egna
- ✅ Ekonomi: inkomstproportionell fördelning av räkningar, Swish-belopp och knapp
- ✅ Plusknapp i varje flik som öppnar en popup med ✕
- ✅ Popup stängs inte om man trycker inne i rutan och släpper utanför

### Idag-sidan
- ✅ Familjeremsa med filter per person, dagsflöde med nu-linje (inte över bottenmenyn)
- ✅ Middag i egen ruta, halv bredd med Handla bredvid
- ✅ Rutor går att fälla ihop (med sammanfattningsrad) och flytta
- ✅ Initial i namncirkeln är bara en bokstav
- ✅ Kortare Idag (förslag 63)

### Kalender
- ✅ Sluttid visas. Pass över midnatt visas som "Dag2" nästa dag, heldag "Dag2" döljs
- ✅ Imorgon-raden och notiser har sluttid
- ✅ Månadsvy, veckoremsa och dagvy med en kolumn per person
- ✅ Upprepning: vardagar, vardagar varannan vecka, slutdatum
- ✅ Ta bort ett tillfälle, detta och framtida, eller alla
- ✅ Kategorier (Jobb m.m.), ändra i efterhand, regler per prefix: M1L/APT/AMÖ/Disp = jobb, Dagkonto/FP/FV/0-dag = ledig

### Handla
- ✅ Flera listor (datum, tillfällen), förslag, avdelningar, vem som lade till
- ✅ Slut hemma: tryck igen för att avmarkera, redigera/ta bort varor, plus
- ✅ Slut hemma → listan Komplettera. Avbockning i valfri lista tar bort den från Komplettera och Slut hemma
- ✅ Avbockade varor läggs automatiskt i kyl/frys/skafferi
- ✅ Prio-markering (!), bara prio-varor syns på Idag
- ✅ "Jag handlar nu" med notis till den andra föräldern och matkostnad
- ✅ Mängder: två rätter med gurka blir 2 gurkor
- ✅ Mest köpta varor räknas först vid avbockning, och inte i testläget

### Mat
- ✅ Ingen separat kameraknapp: + ger valet Skanna eller Skriv på Skafferi och Slut hemma (PR #15)
- ✅ Skafferi: skanna in varor med streckkod (Open Food Facts + appens minne), skanna tom förpackning på Slut hemma (PR #11)
- 🟡 Skafferi: egen plats för Kryddor (även vid skanning, kryddor hamnar där av sig själva). Byggt, väntar på merge (PR #12)
- 🟡 Skafferi: tydlig lista över skafferivaror (src/lib/pantryStaples.js). Avbockade torrvaror och konserver hamnar i Skafferi utan bäst före, knäckebröd räknas inte som färskt bröd, "på burk"/"torkade" känns igen, skanning av konserver och nötter hamnar rätt. Väntar på merge (PR #17)
- ✅ Veckomeny som färgade kort, håll inne för att byta dag
- ✅ Föreslå hela veckan
- ✅ Föreslagna rätter går att redigera och dölja
- ✅ Varor med mängd på alla rätter, även egna, valbara vid ny rätt
- ✅ Recept från länk (varor, portioner, gör så här), 📖 på Idag och köksskärmen
- ✅ Sökfältet hoppar inte bakom tangentbordet

### Sysslor
- ✅ Återkommande dag/vecka/månad. Med datum syns de först den dagen, utan datum varje dag tills de är gjorda
- ✅ Tilldela. Den tilldelade får äran, annars den som bockar av
- ✅ Dela sysslor med det andra hemmet

### VAB och sjukdagar
- ✅ VAB från barnets skoltid i kalendern, vem som vabbade, arbetstid från passen, allt går att ändra
- ✅ "Ingen behövde vabba" som förval när skolan inte krockar med jobb
- ✅ Sjukdom, temperatur, "sjuk imorgon också"
- ✅ Fliken heter "VAB & Sjukdagar", sjukfrånvaro för vuxna
- ✅ Påminnelse söndag kväll om FK, bocka av som anmält

### Statistik
- ✅ Egen sida: sysslor, sjuk & VAB, mat & handla, hämta
- ✅ Juhanis sjukdagar räknas från början

### Delad vårdnad
- ✅ Koppla ihop hushåll med kod. Delas: kalender, schema, bil, barnets VAB
- ✅ Varannan vecka, byte söndag ca 18, notis kvällen före
- ✅ Engångsflytt av bytet, lov och semester
- ✅ Packlista inför bytet, delad mellan hemmen
- ✅ Lämna/hämta delas inte med andra hemmet

### Lämna och hämta
- ✅ Förval efter kalendern (den som är ledig), "Båda", egen sida, påminnelse på Idag, statistik
- 🟡 VAB för barnet döljer hämtningen den dagen (och lämningen om VAB börjar före skolan), utan varningar. Sidan visar "Juhani är hemma, Magnus vabbar"

### Bilen
- ✅ Kostnader, vem som betalat, delas eller inte (bensin = info), Swish, reglerat
- ✅ Bilpåminnelser flyttade från Påminnelser till Bilen
- ✅ Att göra (tvätta, boka service m.m.), delas mellan hemmen. Datum och Att göra ihopslagna
- ✅ Bilfakta efter regnummer (Toyota Yaris inläst), automatisk besiktning, skatt och däckbyte
- ✅ Skatten som kostnad, vy för kommande kostnader
- 🟡 Kostnaderna sorterade per månad, varje månad fälls ut, "Markera reglerad" per månad med ✓ Reglerad-märke (PR, ej mergad)

### Ekonomi
- ✅ Fasta och engångsräkningar, historik
- ✅ Alla kostnader kan vara återkommande månad/kvartal/år och tas bort
- ✅ Abonnemang med redigerbar lista med tjänster
- ✅ Övertid: minuter på jobbpass, faktisk sluttid visas, kollektivavtalets uträkning (lön 43 670 kr), under 15 min ersätts alltid, påminnelse näst sista dagen i månaden
- ✅ OB och storhelgstillägg (2026-12-25, PR #24): kalkylator under Ekonomi → Övertid + OB för schemalagt jobbpass i kalendern. Övertid ger aldrig OB.
- ✅ OB och övertid per månad från schemat (2026-12-25, PR #25): jobbpass i kalendern räknas automatiskt, enkel/kvalificerad/storhelg och övertid per månad.
- ✅ Överliggningar i OB (2026-12-25, PR #26): turregister, obetald vila ger ingen OB, kvartstid ¼. Migration 047 körd.
- 🟡 Turtider per månad (2026-12-25): turlistan ändras varje månad, så tider sparas per månad och tur. Väntar på merge.

### Medicin
- ✅ Per person, doser med klockslag, flaska/ask/doser (nässpray)
- ✅ Antal förpackningar hemma med −/+, påminnelse bara när inga finns och 5 dagar kvar
- ✅ Visa/inte visa på Idag per medicin, försvinner när den är tagen, partnern ser och får notis, Påminn-knapp
- ✅ Räknas bara ner när barnet är hos oss, andra hemmets mängd syns (bara läsa)

### Familj och inställningar
- ✅ Ordning på familjemedlemmar (styr Idag och kalenderns dagvy), smeknamn som bara syns för en själv
- ✅ Anpassa menyn: dölja och sortera sidor och undersidor, även bottenmenyn. Kopplade saker döljs också
- ✅ Testläge, tydligt på alla sidor, räknas inte i statistiken
- ✅ Profilbilder, färgtema och säsong, väderort, gäster (mor- och farföräldrar), export av data
- ✅ Mer-sidan i grupper

### Köksskärmen (iPad)
- ✅ Köksskärm med lappar, sysslor, handla, Meddelanden och Snart
- ✅ Väder, nattläge 21–06, helskärm, håller skärmen vaken, prio-varor först

### Övrigt
- ✅ Testsvit (Vitest) och rättning av alla 21 fel den hittade (PR #13, mergad 2026-11-12)
- ✅ Lappar med figurer och "till", "+ Lapp" som post-it på familjeraden
- ✅ Meddelanden inom familjen och mellan hushållen
- ✅ Årliga påminnelser, födelsedagar och presentidéer
- ✅ Barnens sida: rutiner, stjärnor, veckopeng, sparmål, humör
- ✅ Pushnotiser: morgon, före händelser, veckoöversikt söndag
- ✅ Startsida för utloggade, med avsnitt om delad vårdnad, bil, mat och medicin
- ✅ Snabbare start och offline
- ✅ Säkerhetsgenomgång (engångskoder)
- ✅ Arbetsflöde: varje ändring på egen gren och PR med testlänk
- ✅ Mappen på Macen hålls i synk med GitHub efter varje merge
