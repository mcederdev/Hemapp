// Gör om en säkerhetskopia till SQL som lägger tillbaka det som saknas.
//   node scripts/restore-backup.mjs 2026-12-28.json.gz > aterstall.sql
// Kör sedan aterstall.sql i Supabase → SQL Editor. Rader som redan finns rörs inte, så det går att köra flera gånger.
// Kopiorna ligger i Supabase → Storage → backups. "All data (.json)" från appen fungerar också.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

// Tabeller som andra pekar på kommer först
export const ORDER = ['households', 'members', 'guests', 'household_links', 'shared_children', 'cars', 'shopping_lists', 'item_catalog', 'chore_plans', 'chore_templates', 'routines',
  'dishes', 'dish_items', 'bills', 'medicines', 'custody', 'events', 'shopping_items', 'barcodes', 'chores', 'routine_checks', 'meal_plan', 'settlements', 'subscriptions', 'grocery_spend',
  'overtime_settings', 'overtime', 'vab_days', 'reminders', 'birthdays', 'notes', 'messages', 'custody_exceptions', 'packing_items', 'medicine_doses', 'medicine_takes', 'pickups', 'moods',
  'pantry_items', 'car_costs', 'car_settlements', 'child_info', 'tour_registers', 'work_duties']
// Ett konto som inte finns (t.ex. i ett nytt projekt) kopplas loss, personen får gå med igen med koden
const ACCOUNT = `case when exists (select 1 from auth.users u where u.id::text = x ->> 'user_id') then x else x || '{"user_id": null}' end`

// Gammal tabell som appen inte använder längre. Den finns bara om städningen 026 inte är körd.
export const LEGACY = ['medicine_doses']

export function restoreSql(tables) {
  const unknown = Object.keys(tables).filter((t) => Array.isArray(tables[t]) && !ORDER.includes(t))
  if (unknown.length) throw new Error(`Okända tabeller i kopian: ${unknown.join(', ')}`)
  const out = ['begin;']
  for (const t of ORDER) {
    const rows = tables[t]
    if (!rows?.length || LEGACY.includes(t)) continue
    // Egen avgränsare som inte finns i texten, så att inget i kopian kan tolkas som SQL
    const json = JSON.stringify(rows)
    let tag = 'kopia'
    while (json.includes(`$${tag}$`)) tag += 'x'
    const row = t === 'members' || t === 'guests' ? ACCOUNT : 'x'
    // Triggrar ska inte räkna om sådant som redan är räknat
    out.push(`alter table public.${t} disable trigger user;`,
      `insert into public.${t} select r.* from jsonb_array_elements($${tag}$${json}$${tag}$::jsonb) x, jsonb_populate_record(null::public.${t}, ${row}) r on conflict do nothing;`,
      `alter table public.${t} enable trigger user;`)
  }
  return [...out, 'commit;', ''].join('\n')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2]
  if (!file) { console.error('Ange filen: node scripts/restore-backup.mjs kopia.json.gz'); process.exit(1) }
  const raw = readFileSync(file)
  const data = JSON.parse((raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw).toString('utf8'))
  process.stdout.write(restoreSql(data.tables || data))
}
