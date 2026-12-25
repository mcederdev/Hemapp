# Tester

```
npm test          # kör allt en gång (gamla node-testerna + Vitest)
npm run test:watch  # kör om testerna när du sparar en fil
```

Allt körs utan webbläsare och utan Supabase, på under en sekund. Tidszonen är låst till
Europe/Stockholm (`vitest.config.js`), så datumtesterna ger samma svar på alla datorer.

| Fil | Vad den testar |
|---|---|
| `finance.test.js` | Räkningar efter inkomst, avrundning, Swish-belopp och mottagare |
| `ics.test.js` | .ics-import och återkommande händelser (RRULE) över månads- och årsskiften och skottår |
| `chores.test.js` | Nästa datum för återkommande sysslor, avbockning och ångra, planer |
| `stars.test.js` | Stjärnor, veckopeng och sparmål |
| `shopping.test.js` | Inga dubbletter på inköpslistan, avdelningar och Övrigt |
| `pantry.test.js` | Vilka varor som räknas som skafferivaror och var de hamnar hemma |
| `quickadd.test.js` | Snabbinmatningen (pluset på Idag) |
| `pickup.test.js` | Lämna och hämta: VAB döljer hämtningen |
| `pickup-page.test.jsx` | Sidan Lämna och hämta ritas upp utan krasch (även med VAB) |
| `event-form.test.js` | Ny och ändrad händelse: nattpass, ett tillfälle eller hela serien |
| `server-tid.test.js` | Notiserna i svensk tid över sommartid, och att servern har samma filer som appen |
| `outbox.test.js` | Ändringar utan nät som servern nekar ligger kvar |
| `genomgang.test.js` | Kvar att swisha, räkningar som slutar, exporten, svenska inloggningsfel |
| `linkInvite.test.js` | Delad vårdnad: D-koden kollas innan hushållet skapas, varning om barnet redan delas |

| `alla33.test.js`, `sidor33.test.jsx` | Punkterna 107–139 |
| `valda-ideer.test.js`, `valda-sidor.test.jsx` | Punkterna 84–105: fast vecka, flera dagar, genomgången, sök, Ångra, infobanken |
| `server-notiser.test.js` | Hela notisfunktionen mot en påhittad databas: vem som får vad och när, och säkerhetskopian |

## Klick i en riktig webbläsare och databasen

```
npm run e2e       # klickar sig igenom appen med en påhittad familj (tests/e2e)
npm run test:db   # kör alla databasändringar i en tom, lokal Postgres och provar en återställning (tests/db)
```

Inget av dem når den riktiga databasen. Allt körs av sig självt på varje PR (`.github/workflows/test.yml`).

## Säkerhetskopior

Varje måndag efter kl 03 sparar notisfunktionen en kopia av alla tabeller i Supabase → Storage → `backups` (de åtta senaste finns kvar).
Så här återställer du:

1. Ladda ner filen, t.ex. `2026-12-28.json.gz`.
2. `node scripts/restore-backup.mjs 2026-12-28.json.gz > aterstall.sql`
3. Kör `aterstall.sql` i Supabase → SQL Editor. Bara rader som saknas läggs till, inget som finns ändras.

Tester vars namn börjar med **Fixad bugg:** var röda när testsviten skrevs (2026-11-12) och
visade fel i koden. De är rättade nu och ska förbli gröna. Hittar du ett nytt fel: skriv ett test
som heter `BUGG: …` och som är rött tills felet är rättat. Alla andra tester ska vara gröna.
