# Övertid & OB

Liten webbsida där kollegor laddar in sitt schema (.ics) och får OB och övertid per månad.
Ligger i Hemappens repo men är en egen Vercel-sida (Root Directory = `kollega`). Fristående från familjens data: ingen inloggning, schemat räknas och sparas bara i webbläsaren.

## Delar
- `src/` – sidan (React + Vite). Uträkningen i `src/lib/` är kopierad från Hemappen (`overtime.js`, `turregister.js`, `trainOvertime.js`, `ics.js`, `rrule.js`). Rätta en regel på båda ställena.
- `api/turregister.py` – Vercel-funktion som tolkar SJ:s turregister (PDF) till JSON. Sparar inget.
- `supabase/functions/kollega` – edge-funktion i Hemappens Supabase. Kontrollerar koderna, lämnar ut turregister och tågtider, och hämtar verkliga tider från Trafikverket var 30:e minut (pg_cron `kollega-train-times`).
- `supabase/migration.sql` – tabellerna `kollega_registers` och `kollega_train_times` (bara edge-funktionen kommer åt dem).

## Koder
Ligger i `app_secrets` i Hemappens databas: `kollega_code` (till kollegor) och `kollega_admin` (för att ladda upp turregister på `/?admin`).
Byt kod: `update app_secrets set value = '…' where name = 'kollega_code';`

## Vercel
Eget projekt med Root Directory `kollega`, framework Vite. Inga miljövariabler behövs.

## Varje månad
Öppna `/?admin`, skriv adminkoden och välj månadens turregister (PDF).

## Test
`npm test` (testet med riktigt turregister körs bara med `TURREGISTER_JSON=/sökväg/register.json`; registret ska inte ligga i repot).
