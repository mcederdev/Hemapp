// Vad som följer med i "All data (.json)". Ett test jämför listan med databasens alla tabeller,
// så en ny tabell måste läggas till antingen här eller i NOT_EXPORTED.
export const EXPORT_TABLES = ['households', 'members', 'events', 'shopping_lists', 'shopping_items', 'item_catalog', 'barcodes', 'chores', 'chore_plans', 'chore_templates', 'routines', 'routine_checks',
  'dishes', 'dish_items', 'meal_plan', 'bills', 'settlements', 'subscriptions', 'grocery_spend', 'overtime', 'overtime_settings', 'vab_days', 'reminders', 'birthdays', 'notes', 'messages',
  'custody', 'custody_exceptions', 'household_links', 'shared_children', 'packing_items', 'medicines', 'medicine_doses', 'medicine_takes', 'pickups', 'moods', 'pantry_items',
  'cars', 'car_costs', 'car_settlements', 'guests', 'child_info', 'tour_registers', 'work_duties']
// Nycklar, koder och telefonernas notisadresser hör inte hemma i en fil man sparar. train_times är tågtider hämtade från Trafikverket. Klockornas koder och tokens följer inte heller med.
export const NOT_EXPORTED = ['app_secrets', 'push_subscriptions', 'guest_invites', 'link_invites', 'train_times', 'watch_devices', 'watch_pair_codes']
// Här väljer behörighetsreglerna raderna (saknar hushållskolumn, eller delas med barnets andra hem)
const BY_RULES = new Set(['events', 'members', 'messages', 'medicine_takes', 'custody', 'custody_exceptions', 'household_links', 'shared_children', 'cars', 'car_costs', 'car_settlements', 'child_info'])

const PAGE = 1000 // Supabase lämnar högst så här många rader åt gången
// Läser alla rader ur en fråga, sida för sida. query() ger en ny fråga varje gång.
export async function readAll(query) {
  const { data, error } = await query()
  if (error || data.length < PAGE) return { data: data || [], error }
  const key = 'id' in data[0] ? 'id' : 'created_at'
  const out = []
  for (let i = 0; ; i += PAGE) {
    const r = await query().order(key).range(i, i + PAGE - 1)
    if (r.error) return { data: out, error: r.error }
    out.push(...r.data)
    if (r.data.length < PAGE) return { data: out, error: null }
  }
}

export async function exportAll(supabase, householdId) {
  const out = {}, failed = []
  for (const t of EXPORT_TABLES) {
    const query = () => { const q = supabase.from(t).select('*'); return t === 'households' ? q.eq('id', householdId) : BY_RULES.has(t) ? q : q.eq('household_id', householdId) }
    const { data, error } = await readAll(query)
    // En tabell som inte är skapad än (databasändringen är inte körd) saknar data att ta med
    if (error && !['PGRST205', '42P01'].includes(error.code)) failed.push(t)
    out[t] = data
  }
  return { out, failed }
}
