// Vad som följer med i "All data (.json)". Ett test jämför listan med databasens alla tabeller,
// så en ny tabell måste läggas till antingen här eller i NOT_EXPORTED.
export const EXPORT_TABLES = ['households', 'members', 'events', 'shopping_lists', 'shopping_items', 'item_catalog', 'barcodes', 'chores', 'chore_plans', 'chore_templates', 'routines', 'routine_checks',
  'dishes', 'dish_items', 'meal_plan', 'bills', 'settlements', 'subscriptions', 'grocery_spend', 'overtime', 'overtime_settings', 'vab_days', 'reminders', 'birthdays', 'notes', 'messages',
  'custody', 'custody_exceptions', 'household_links', 'shared_children', 'packing_items', 'medicines', 'medicine_doses', 'medicine_takes', 'pickups', 'moods', 'pantry_items',
  'cars', 'car_costs', 'car_settlements', 'guests']
// Nycklar, koder och telefonernas notisadresser hör inte hemma i en fil man sparar
export const NOT_EXPORTED = ['app_secrets', 'push_subscriptions', 'guest_invites', 'link_invites']
// Här väljer behörighetsreglerna raderna (saknar hushållskolumn, eller delas med barnets andra hem)
const BY_RULES = new Set(['events', 'members', 'messages', 'medicine_takes', 'custody', 'custody_exceptions', 'household_links', 'shared_children', 'cars', 'car_costs', 'car_settlements'])

const PAGE = 1000 // Supabase lämnar högst så här många rader åt gången
export async function exportAll(supabase, householdId) {
  const out = {}, failed = []
  for (const t of EXPORT_TABLES) {
    const query = () => { const q = supabase.from(t).select('*'); return t === 'households' ? q.eq('id', householdId) : BY_RULES.has(t) ? q : q.eq('household_id', householdId) }
    let { data, error } = await query()
    if (!error && data.length >= PAGE) {
      const key = 'id' in data[0] ? 'id' : 'created_at'
      data = []
      for (let i = 0; ; i += PAGE) {
        const r = await query().order(key).range(i, i + PAGE - 1)
        if (r.error) { error = r.error; break }
        data.push(...r.data)
        if (r.data.length < PAGE) break
      }
    }
    if (error) failed.push(t)
    out[t] = data || []
  }
  return { out, failed }
}
